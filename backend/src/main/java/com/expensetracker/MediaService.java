package com.expensetracker;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class MediaService {
    static final long PHOTO_BYTES = 15_000_000;
    static final long VIDEO_BYTES = 100_000_000;
    static final int PHOTOS = 6;
    static final int VIDEOS = 1;
    private static final Set<String> ALLOWED = Set.of("image/jpeg", "image/png", "image/webp",
        "image/heic", "image/heif", "video/mp4", "video/quicktime");
    private final JdbcTemplate db;
    private final Optional<MediaStorage> storage;
    private final long quota;
    private final boolean uploads;

    MediaService(JdbcTemplate db, Optional<MediaStorage> storage,
                 @Value("${MEDIA_QUOTA_BYTES:500000000}") long quota,
                 @Value("${MEDIA_UPLOADS_ENABLED:false}") boolean uploads) {
        this.db = db;
        this.storage = storage;
        this.quota = quota;
        this.uploads = uploads;
        if (quota < 1) throw new IllegalStateException("MEDIA_QUOTA_BYTES must be positive");
    }

    record Upload(UUID clientId, String type, long bytes) {
        void validate() {
            if (clientId == null || type == null || !ALLOWED.contains(type))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "MEDIA_TYPE");
            if (bytes < 1 || bytes > (video() ? VIDEO_BYTES : PHOTO_BYTES))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "MEDIA_SIZE");
        }

        boolean video() { return type.startsWith("video/"); }
    }
    record Reservation(UUID id, String status, String uploadUrl) {}
    record Status(String status) {}
    record Link(String url, int expiresIn) {}
    record Item(UUID id, String date, String type, long bytes, String status, Integer durationMs,
                String thumbnailUrl, String failure) {}
    record Album(List<Item> items, long usedBytes, long quotaBytes, boolean uploadsEnabled) {}
    record Usage(long bytes, int photos, int videos, int nextPosition) {
        void check(Upload file, long quota) {
            if (bytes > quota - file.bytes) throw new ResponseStatusException(HttpStatus.CONFLICT, "MEDIA_QUOTA");
            if (file.video() ? videos >= VIDEOS : photos >= PHOTOS)
                throw new ResponseStatusException(HttpStatus.CONFLICT, file.video() ? "MEDIA_VIDEOS" : "MEDIA_PHOTOS");
        }
    }

    private String scope() {
        return storage.map(MediaStorage::id).orElse("");
    }

    private boolean acceptingUploads() {
        return uploads && storage.isPresent() && Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM media_worker_health
                           WHERE storage_id = ? AND checked_at > now() - interval '10 minutes')
            """, Boolean.class, scope()));
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "MEDIA_UNAVAILABLE");
    }

    /**
     * Lock one member before counting all reservations. Concurrent tabs and API instances
     * cannot both allocate the last slot. Never keep this lock during a file transfer.
     */
    private void verifiedOwner(long owner) {
        var verified = db.queryForList("""
            SELECT email_verified_at IS NOT NULL FROM user_info
            WHERE seq = ? AND account_status = 'ACTIVE' FOR UPDATE
            """, Boolean.class, owner);
        if (verified.isEmpty() || !verified.getFirst())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "MEDIA_VERIFY");
    }

    private Usage usage(long owner, LocalDate day) {
        return db.queryForObject("""
            SELECT coalesce(sum(bytes), 0),
                count(*) FILTER (WHERE journal_date = ? AND content_type LIKE 'image/%'),
                count(*) FILTER (WHERE journal_date = ? AND content_type LIKE 'video/%'),
                coalesce(max(sort_order) FILTER (WHERE journal_date = ?), -1) + 1
            FROM journal_media WHERE user_seq = ? AND status <> 'failed'
                AND (status <> 'pending' OR expires_at > now())
            """, (r, n) -> new Usage(r.getLong(1), r.getInt(2), r.getInt(3), r.getInt(4)), day, day, day, owner);
    }

    @Transactional
    Reservation reserve(long owner, LocalDate day, Upload file) {
        if (file == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "MEDIA_TYPE");
        file.validate();
        verifiedOwner(owner);
        if (!acceptingUploads()) throw unavailable();
        var store = storage.orElseThrow(MediaService::unavailable);
        // Count grants, including retries and deliberately cancelled reservations.
        Boolean limited = db.queryForObject("""
            SELECT count(*) >= 120 OR count(*) FILTER (WHERE created_at > now() - interval '1 minute') >= 20
            FROM media_upload_attempt WHERE user_seq = ? AND created_at > now() - interval '1 hour'
            """, Boolean.class, owner);
        if (Boolean.TRUE.equals(limited)) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "MEDIA_RATE");
        db.update("INSERT INTO media_upload_attempt(user_seq) VALUES (?)", owner);
        var existing = db.query("""
            SELECT id, staging_id, status, expires_at <= now() AS expired, content_type, bytes, journal_date, storage_id
            FROM journal_media WHERE user_seq = ? AND client_id = ? FOR UPDATE
            """, (r, n) -> {
                String status = r.getString("status");
                if (!day.equals(r.getObject("journal_date", LocalDate.class)) || !file.type.equals(r.getString("content_type"))
                    || file.bytes != r.getLong("bytes") || !store.id().equals(r.getString("storage_id"))
                    || ("pending".equals(status) && r.getBoolean("expired")))
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "MEDIA_EXPIRED");
                return new Reservation(r.getObject("id", UUID.class), status,
                    "pending".equals(status) ? store.upload(r.getObject("staging_id", UUID.class), file.type, file.bytes) : null);
            }, owner, file.clientId);
        if (!existing.isEmpty()) return existing.getFirst();

        Usage used = usage(owner, day);
        used.check(file, quota);
        // A media-only diary is valid. Never replace text or mood already entered on this day.
        db.update("INSERT INTO daily_journal(user_seq, journal_date) VALUES (?, ?) ON CONFLICT DO NOTHING", owner, day);
        UUID id = UUID.randomUUID();
        UUID staging = UUID.randomUUID();
        db.update("""
            INSERT INTO journal_media(id, user_seq, journal_date, client_id, storage_id, staging_id,
                                      content_type, bytes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, id, owner, day, file.clientId, store.id(), staging, file.type, file.bytes, used.nextPosition);
        return new Reservation(id, "pending", store.upload(staging, file.type, file.bytes));
    }

    @Transactional
    Status complete(long owner, UUID id) {
        verifiedOwner(owner);
        var row = db.query("""
            SELECT status, expires_at <= now(), storage_id FROM journal_media
            WHERE user_seq = ? AND id = ? FOR UPDATE
            """, (r, n) -> {
                String state = r.getString(1);
                if ("pending".equals(state)) {
                    if (r.getBoolean(2)) throw new ResponseStatusException(HttpStatus.CONFLICT, "MEDIA_EXPIRED");
                    if (!scope().equals(r.getString(3)) || !uploads) throw unavailable();
                }
                return state;
            }, owner, id);
        if (row.isEmpty()) throw missing();
        if (!"pending".equals(row.getFirst())) return new Status(row.getFirst());
        db.update("UPDATE journal_media SET status = 'processing' WHERE user_seq = ? AND id = ?", owner, id);
        return new Status("processing");
    }

    /** FOR SHARE serializes issuance against a concurrent delete. Only one bounded month of thumbnails. */
    @Transactional
    Album list(long owner, LocalDate start, LocalDate end, boolean month) {
        var items = db.query("""
            SELECT id, journal_date, content_type, bytes, status, duration_ms, object_id, storage_id, failure_code
            FROM journal_media WHERE user_seq = ? AND journal_date >= ? AND journal_date < ?
                AND (NOT ? OR status = 'ready') AND (status <> 'pending' OR expires_at > now())
            ORDER BY journal_date DESC, sort_order, created_at, id FOR SHARE
            """, (r, n) -> {
                boolean ready = "ready".equals(r.getString(5)) && scope().equals(r.getString(8));
                return new Item(r.getObject(1, UUID.class), r.getObject(2, LocalDate.class).toString(), r.getString(3), r.getLong(4),
                    r.getString(5), r.getObject(6, Integer.class),
                    ready ? storage.orElseThrow().download(r.getObject(7, UUID.class), MediaStorage.Variant.thumb) : null,
                    r.getString(9));
            }, owner, start, end, month);
        return new Album(items, usage(owner, start).bytes(), quota, acceptingUploads());
    }

    @Transactional
    Link link(long owner, UUID id, MediaStorage.Variant variant) {
        List<Link> result = db.query("""
            SELECT object_id, storage_id FROM journal_media
            WHERE user_seq = ? AND id = ? AND status = 'ready' FOR SHARE
            """, (r, n) -> {
                if (!scope().equals(r.getString(2))) throw unavailable();
                return new Link(storage.orElseThrow().download(r.getObject(1, UUID.class), variant),
                    MediaStorageConfig.LINK_SECONDS);
            }, owner, id);
        if (result.isEmpty()) throw missing();
        return result.getFirst();
    }

    @Transactional
    void order(long owner, LocalDate day, List<UUID> ids) {
        if (ids == null || ids.isEmpty() || ids.size() > PHOTOS + VIDEOS || ids.stream().anyMatch(java.util.Objects::isNull)
                || new HashSet<>(ids).size() != ids.size())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "MEDIA_ORDER");
        verifiedOwner(owner);
        if (!uploads) throw unavailable();
        var active = db.queryForList("""
            SELECT id FROM journal_media WHERE user_seq = ? AND journal_date = ? AND status <> 'failed'
                AND (status <> 'pending' OR expires_at > now()) FOR UPDATE
            """, UUID.class, owner, day);
        if (active.size() != ids.size() || !active.containsAll(ids))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "MEDIA_ORDER");
        db.batchUpdate("UPDATE journal_media SET sort_order = ? WHERE user_seq = ? AND journal_date = ? AND id = ?",
            ids, PHOTOS + VIDEOS, (ps, id) -> {
                ps.setInt(1, ids.indexOf(id));
                ps.setLong(2, owner);
                ps.setObject(3, day);
                ps.setObject(4, id);
            });
    }

    void remove(long owner, UUID id) {
        if (db.update("DELETE FROM journal_media WHERE user_seq = ? AND id = ?", owner, id) == 0)
            throw missing();
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "MEDIA_MISSING");
    }
}
