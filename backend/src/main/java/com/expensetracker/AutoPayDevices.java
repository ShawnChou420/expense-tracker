package com.expensetracker;

import static com.expensetracker.AutoPayInput.bad;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * App-session operations issue only a five-minute pairing code. Device operations cannot read
 * private data. The replacement credential is proven by a separate round trip before revocation.
 */
@Service
class AutoPayDevices {
    static final String CODE_PREFIX = "apc_";
    static final String TOKEN_PREFIX = "apd_";
    static final Pattern CODE = Pattern.compile("apc_[A-Za-z0-9]{32}");
    static final Pattern TOKEN = Pattern.compile("apd_[A-Za-z0-9]{32}");
    static final int ISSUE_LIMIT = 5;
    static final int MAX_DEVICES = 12;

    private final JdbcTemplate db;
    private final ActivityLog activity;
    private final AutoPayThrottle throttle;
    private final boolean enabled;

    AutoPayDevices(JdbcTemplate db, ActivityLog activity, AutoPayThrottle throttle,
                   @Value("${AUTOPAY_ENABLED:false}") boolean enabled) {
        this.db = db;
        this.activity = activity;
        this.throttle = throttle;
        this.enabled = enabled;
    }

    private void requireEnabled() {
        if (!enabled) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AUTOPAY_PAUSED");
    }

    static void requireVerified(JdbcTemplate db, long owner) {
        Boolean ok = db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM user_info
                WHERE seq = ? AND account_status = 'ACTIVE' AND email_verified_at IS NOT NULL)
            """, Boolean.class, owner);
        if (!Boolean.TRUE.equals(ok))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "AUTOPAY_VERIFY_EMAIL");
    }

    /** Serialize all v3 writes for ONE owner, including different devices sending matching taps. */
    void lock(long owner) {
        db.queryForList("SELECT pg_advisory_xact_lock(?)", QuickEntryController.lockKey(owner, "autopay-v3"));
    }

    static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "AUTOPAY_NOT_FOUND");
    }

    static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "AUTOPAY_CONFLICT");
    }

    static ResponseStatusException invalidCode() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "AUTOPAY_INVALID_CODE");
    }

    static ResponseStatusException unauthorized() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "AUTOPAY_INVALID_DEVICE");
    }

    private void requireActive(long owner, UUID id) {
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM autopay_device WHERE user_seq = ? AND id = ?
                    AND revoked_at IS NULL AND tested_at IS NOT NULL)
                """, Boolean.class, owner, id))) throw missing();
    }

    @Transactional
    Map<String, Object> requestCode(long owner, Map<String, Object> body) {
        requireEnabled();
        AutoPayInput.only(body, Set.of("label", "replacesId"));
        String label = AutoPayInput.text(body.get("label"), 40);
        UUID replaces = AutoPayInput.optionalId(body.get("replacesId"));
        lock(owner);
        requireVerified(db, owner);
        if (replaces != null) requireActive(owner, replaces);
        Integer issued = db.queryForObject("""
            SELECT count(*) FROM autopay_pairing
             WHERE user_seq = ? AND created_at > now() - interval '10 minutes'
            """, Integer.class, owner);
        if (issued != null && issued >= ISSUE_LIMIT) throw AutoPayThrottle.busy();
        Integer active = db.queryForObject("""
            SELECT count(*) FROM autopay_device WHERE user_seq = ? AND revoked_at IS NULL
                AND (tested_at IS NOT NULL OR paired_at > now() - interval '10 minutes')
            """, Integer.class, owner);
        if (replaces == null && active != null && active >= MAX_DEVICES) throw conflict();
        db.update("""
            UPDATE autopay_pairing SET cancelled_at = now()
             WHERE user_seq = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
            """, owner);
        String code = QuickEntryService.newSecret(CODE_PREFIX);
        return db.queryForObject("""
            INSERT INTO autopay_pairing(user_seq, label, code_hash, replaces_id)
            VALUES (?, ?, ?, ?) RETURNING id, expires_at
            """, (rs, row) -> Map.<String, Object>of(
                "id", rs.getString("id"), "code", code, "expiresAt", time(rs, "expires_at")),
                owner, label.isEmpty() ? "iPhone" : label, QuickEntryService.hash(code), replaces);
    }

    @Transactional
    void cancel(long owner, UUID id) {
        lock(owner);
        db.update("""
            UPDATE autopay_pairing SET cancelled_at = now()
             WHERE user_seq = ? AND id = ? AND used_at IS NULL AND cancelled_at IS NULL
            """, owner, id);
    }

    @Transactional
    Map<String, Object> pair(Map<String, Object> body, String remoteAddress) {
        requireEnabled();
        throttle.limit("pair", remoteAddress, 10);
        AutoPayInput.only(body, Set.of("code"));
        if (!(body.get("code") instanceof String code) || !CODE.matcher(code).matches()) throw invalidCode();
        String hash = QuickEntryService.hash(code);
        List<Long> owners = db.query("""
            SELECT user_seq FROM autopay_pairing
             WHERE code_hash = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
            """, (rs, row) -> rs.getLong(1), hash);
        if (owners.isEmpty()) throw invalidCode();
        long owner = owners.getFirst();
        lock(owner);
        record Pairing(UUID id, String label, UUID replaces) {}
        List<Pairing> pairs = db.query("""
            UPDATE autopay_pairing p SET used_at = now()
             WHERE p.user_seq = ? AND p.code_hash = ? AND p.used_at IS NULL
               AND p.cancelled_at IS NULL AND p.expires_at > clock_timestamp()
               AND EXISTS (SELECT 1 FROM user_info u WHERE u.seq = p.user_seq
                  AND u.account_status = 'ACTIVE' AND u.email_verified_at IS NOT NULL)
            RETURNING id, label, replaces_id
            """, (rs, row) -> new Pairing(rs.getObject("id", UUID.class), rs.getString("label"),
                rs.getObject("replaces_id", UUID.class)), owner, hash);
        if (pairs.isEmpty()) throw invalidCode();
        Pairing pair = pairs.getFirst();
        if (pair.replaces() != null) requireActive(owner, pair.replaces());
        String token = QuickEntryService.newSecret(TOKEN_PREFIX);
        UUID device = db.queryForObject("""
            INSERT INTO autopay_device(user_seq, label, token_hash, replaces_id)
            VALUES (?, ?, ?, ?) RETURNING id
            """, UUID.class, owner, pair.label(), QuickEntryService.hash(token), pair.replaces());
        db.update("UPDATE autopay_pairing SET device_id = ? WHERE id = ? AND user_seq = ?", device, pair.id(), owner);
        activity.success(owner, "AUTOPAY_PAIRED", Map.of());
        return Map.of("deviceId", device, "token", token, "testWithinMinutes", 10);
    }

    record Device(long owner, UUID id, UUID replaces, ZoneId zone, boolean direct, boolean tested) {}

    @Transactional(propagation = Propagation.MANDATORY)
    Device authenticate(String header, String remoteAddress) {
        requireEnabled();
        throttle.limit("source", remoteAddress, 180);
        if (header == null || !header.regionMatches(true, 0, "Bearer ", 0, 7)) throw unauthorized();
        String token = header.substring(7);
        if (!TOKEN.matcher(token).matches()) throw unauthorized();
        String hash = QuickEntryService.hash(token);
        throttle.limit("token", hash, 30);
        List<Long> owners = db.query("""
            SELECT user_seq FROM autopay_device WHERE token_hash = ? AND revoked_at IS NULL
            """, (rs, row) -> rs.getLong(1), hash);
        if (owners.isEmpty()) throw unauthorized();
        // Re-check under the owner's lock: no event may sneak through after a successful revoke.
        long owner = owners.getFirst();
        lock(owner);
        List<Device> rows = db.query("""
            SELECT d.id, d.replaces_id, d.direct_book, d.tested_at IS NOT NULL AS tested,
                   coalesce(p.time_zone, 'Australia/Sydney') AS time_zone
            FROM autopay_device d
            JOIN user_info u ON u.seq = d.user_seq AND u.account_status = 'ACTIVE'
            LEFT JOIN user_preferences p ON p.user_seq = d.user_seq
            WHERE d.user_seq = ? AND d.token_hash = ? AND d.revoked_at IS NULL
              AND (d.tested_at IS NOT NULL OR d.paired_at > clock_timestamp() - interval '10 minutes')
            """, (rs, row) -> new Device(owner, rs.getObject("id", UUID.class),
                rs.getObject("replaces_id", UUID.class), ZoneId.of(rs.getString("time_zone")),
                rs.getBoolean("direct_book"), rs.getBoolean("tested")), owner, hash);
        if (rows.isEmpty()) throw unauthorized();
        return rows.getFirst();
    }

    @Transactional
    Map<String, Object> test(String header, String remoteAddress, Map<String, Object> body) {
        Device device = authenticate(header, remoteAddress);
        if (body != null && !body.isEmpty()) throw bad();
        if (!device.tested()) {
            requireVerified(db, device.owner());
            if (device.replaces() != null) {
                requireActive(device.owner(), device.replaces());
                revokeInternal(device.owner(), device.replaces(), device.id());
            }
            activity.success(device.owner(), "AUTOPAY_TEST_SUCCEEDED", Map.of());
        }
        db.update("UPDATE autopay_device SET tested_at = now() WHERE id = ? AND user_seq = ?",
            device.id(), device.owner());
        return Map.of("ok", true, "result", "TESTED");
    }

    @Transactional
    void setDirect(long owner, UUID id, Map<String, Object> body) {
        AutoPayInput.only(body, Set.of("directBook"));
        boolean enable = AutoPayInput.flag(body.get("directBook"));
        lock(owner);
        if (enable) {
            requireEnabled();
            requireVerified(db, owner);
        }
        requireActive(owner, id);
        db.update("UPDATE autopay_device SET direct_book = ? WHERE user_seq = ? AND id = ?", enable, owner, id);
        activity.success(owner, "AUTOPAY_DIRECT_CHANGED", Map.of("enabled", enable));
    }

    @Transactional
    void revoke(long owner, UUID id) {
        lock(owner);
        if (revokeInternal(owner, id, null) == 0) throw missing();
        activity.success(owner, "AUTOPAY_REVOKED", Map.of());
    }

    private int revokeInternal(long owner, UUID id, UUID keep) {
        db.update("""
            UPDATE autopay_pairing SET cancelled_at = now()
             WHERE user_seq = ? AND replaces_id = ? AND used_at IS NULL AND cancelled_at IS NULL
            """, owner, id);
        return db.update("""
            UPDATE autopay_device SET revoked_at = now(), direct_book = false
             WHERE user_seq = ? AND revoked_at IS NULL
               AND (id = ? OR (replaces_id = ? AND tested_at IS NULL AND id IS DISTINCT FROM ?))
            """, owner, id, id, keep);
    }

    static Instant time(ResultSet rs, String column) throws SQLException {
        var t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }

    record DeviceInfo(UUID id, String label, Instant pairedAt, Instant testedAt, Instant firstEventAt,
                      Instant lastEventAt, Instant revokedAt, boolean directBook, boolean expired) {}

    @Transactional(readOnly = true)
    Map<String, Object> status(long owner) {
        List<DeviceInfo> devices = db.query("""
            SELECT id, label, paired_at, tested_at, first_event_at, last_event_at, revoked_at, direct_book,
                   tested_at IS NULL AND paired_at <= now() - interval '10 minutes' AS expired
            FROM autopay_device WHERE user_seq = ?
            ORDER BY (revoked_at IS NULL AND
                (tested_at IS NOT NULL OR paired_at > now() - interval '10 minutes')) DESC,
                paired_at DESC LIMIT 24
            """, (rs, row) -> new DeviceInfo(rs.getObject("id", UUID.class), rs.getString("label"),
                time(rs, "paired_at"), time(rs, "tested_at"), time(rs, "first_event_at"),
                time(rs, "last_event_at"), time(rs, "revoked_at"), rs.getBoolean("direct_book"),
                rs.getBoolean("expired")), owner);
        return db.queryForObject("""
            SELECT u.email_verified_at IS NOT NULL AS verified,
                EXISTS(SELECT 1 FROM quick_entry_token WHERE user_seq = u.seq AND revoked_at IS NULL) AS legacy,
                (SELECT count(*) FROM autopay_event WHERE user_seq = u.seq AND status = 'PENDING') AS pending,
                (SELECT id FROM autopay_pairing WHERE user_seq = u.seq AND used_at IS NULL
                    AND cancelled_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1) AS pairing
            FROM user_info u WHERE u.seq = ?
            """, (rs, row) -> {
                Map<String, Object> status = new LinkedHashMap<>();
                status.put("enabled", enabled);
                status.put("verified", rs.getBoolean("verified"));
                status.put("legacyActive", rs.getBoolean("legacy"));
                status.put("pendingCount", rs.getInt("pending"));
                status.put("pairingId", rs.getString("pairing"));
                status.put("devices", devices);
                return status;
            }, owner);
    }

    @Scheduled(cron = "0 20 3 * * *", zone = "Australia/Sydney")
    void purge() {
        db.update("DELETE FROM autopay_pairing WHERE expires_at < now() - interval '1 day'");
        db.update("""
            DELETE FROM autopay_device d WHERE tested_at IS NULL AND paired_at < now() - interval '2 days'
                AND NOT EXISTS (SELECT 1 FROM autopay_pairing p WHERE p.user_seq=d.user_seq AND p.device_id=d.id)
            """);
    }
}
