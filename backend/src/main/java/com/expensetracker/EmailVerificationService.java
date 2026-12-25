package com.expensetracker;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Objects;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class EmailVerificationService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate db;
    private final MailService mail;
    private final AuthService auth;

    EmailVerificationService(JdbcTemplate db, MailService mail, AuthService auth) {
        this.db = db;
        this.mail = mail;
        this.auth = auth;
    }

    record Status(boolean available, boolean verified, String maskedEmail, String pendingEmail,
                  boolean pendingChange, String delivery, int resendAfterSeconds) {}
    private record Owner(String address, boolean verified) {}

    static String mask(String email) {
        if (email == null || !email.contains("@")) return "";
        int at = email.lastIndexOf('@');
        if (at < 1 || at == email.length() - 1) return "";
        String first = email.substring(0, email.offsetByCodePoints(0, 1));
        return first + "•••" + email.substring(at);
    }

    Status status(long owner) {
        return db.queryForObject("""
            SELECT u.email_normalized, u.email_verified_at IS NOT NULL, v.target_email, v.purpose,
              CASE WHEN v.consumed_at IS NOT NULL OR v.invalidated_at IS NOT NULL THEN NULL
                   WHEN v.expires_at <= now() THEN 'EXPIRED'
                   WHEN v.delivery = 'QUEUED' AND v.created_at < now() - interval '90 seconds' THEN 'FAILED'
                   ELSE v.delivery END AS delivery,
              GREATEST(0, CEIL(EXTRACT(epoch FROM (v.created_at + interval '60 seconds' - now()))))::int AS wait
            FROM user_info u LEFT JOIN LATERAL (
              SELECT * FROM email_verification_link WHERE user_seq = u.seq ORDER BY created_at DESC LIMIT 1
            ) v ON true WHERE u.seq = ?
            """, (rs, row) -> {
                String delivery = rs.getString("delivery");
                boolean pending = delivery != null && !delivery.equals("EXPIRED");
                return new Status(mail.linksEnabled(), rs.getBoolean(2), mask(rs.getString(1)),
                    pending ? mask(rs.getString(3)) : "", pending && "CHANGE".equals(rs.getString(4)),
                    Objects.requireNonNullElse(delivery, "NONE"), rs.getInt("wait"));
            }, owner);
    }

    private Owner lock(long owner) {
        var rows = db.query("""
            SELECT email_normalized, email_verified_at IS NOT NULL FROM user_info
            WHERE seq = ? AND account_status = 'ACTIVE' FOR UPDATE
            """, (rs, row) -> new Owner(rs.getString(1), rs.getBoolean(2)), owner);
        if (rows.isEmpty()) throw invalid();
        return rows.getFirst();
    }

    static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** Serialize on the account and target before checking the rolling limits or superseding an older link. */
    @Transactional
    void request(long owner, String target, String password, String locale) {
        if (!mail.linksEnabled()) {
            if (target != null && !auth.accountFor(owner).hasPassword())
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, AuthService.GOOGLE_EMAIL_CHANGE_DISABLED);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "DISABLED");
        }
        var member = lock(owner);
        String address = target == null ? member.address() : target;
        AuthController.validateAddress(address);
        String email = AuthService.normalizeEmail(address);
        boolean change = !email.equals(member.address());
        if (change) auth.reauthenticateEmail(owner, password);
        else if (member.verified()) return;

        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 25))", (rs, row) -> true, email);
        boolean limited = Boolean.TRUE.equals(db.queryForObject("""
            SELECT count(*) FILTER (WHERE user_seq = ?) >= 5
                OR count(*) FILTER (WHERE target_email = ?) >= 5
                OR COALESCE(max(created_at) > clock_timestamp() - interval '60 seconds', false)
              FROM email_verification_link
             WHERE (user_seq = ? OR target_email = ?) AND created_at > clock_timestamp() - interval '1 hour'
            """, Boolean.class, owner, email, owner, email));
        if (limited) throw EmailRateLimit.limited();
        invalidate(owner);
        UUID id = UUID.randomUUID();
        String token = newToken();
        String language = MailTemplate.language(locale);
        db.update("""
            INSERT INTO email_verification_link(id, user_seq, token_hash, purpose, target_email, language)
            VALUES (?, ?, ?, ?, ?, ?)
            """, id, owner, AuthService.hash(token), change ? "CHANGE" : "VERIFY", email, language);
        mail.submit(id, email, MailTemplate.link(language, change, mail.verificationUrl(token)),
            () -> Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM email_verification_link WHERE id = ? AND delivery = 'QUEUED'
                   AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at > now())
                """, Boolean.class, id)),
            providerId -> db.update("""
                UPDATE email_verification_link SET provider_id = ?, delivery = ?
                WHERE id = ? AND delivery = 'QUEUED' AND invalidated_at IS NULL AND consumed_at IS NULL
                """, providerId, providerId == null ? "FAILED" : "SENT", id));
    }

    @Transactional
    void cancel(long owner) {
        lock(owner);
        invalidate(owner);
    }

    private void invalidate(long owner) {
        db.update("""
            UPDATE email_verification_link SET invalidated_at = now()
            WHERE user_seq = ? AND consumed_at IS NULL AND invalidated_at IS NULL
            """, owner);
    }

    /** No authenticated session is issued. The owner always comes from the one-time digest. */
    @Transactional
    boolean confirm(String raw) {
        if (raw == null || !raw.matches("[a-zA-Z0-9_-]{43}")) throw invalid();
        String digest = AuthService.hash(raw);
        var owners = db.queryForList("SELECT user_seq FROM email_verification_link WHERE token_hash = ?", Long.class, digest);
        if (owners.isEmpty()) throw invalid();
        long owner = owners.getFirst();
        // Use the same lock order as resend, password changes and cancellation.
        var member = lock(owner);
        record Link(String email, boolean change, String language) {}
        var links = db.query("""
            UPDATE email_verification_link SET consumed_at = clock_timestamp()
             WHERE token_hash = ? AND user_seq = ? AND expires_at > clock_timestamp()
               AND consumed_at IS NULL AND invalidated_at IS NULL AND delivery <> 'BOUNCED'
             RETURNING target_email, purpose, language
            """, (rs, row) -> new Link(rs.getString(1), "CHANGE".equals(rs.getString(2)), rs.getString(3)), digest, owner);
        if (links.isEmpty()) {
            String state = db.queryForObject("""
                SELECT CASE WHEN consumed_at IS NOT NULL THEN 'USED'
                            WHEN invalidated_at IS NOT NULL THEN 'REPLACED'
                            WHEN expires_at <= clock_timestamp() THEN 'EXPIRED' ELSE 'INVALID' END
                FROM email_verification_link WHERE token_hash = ? AND user_seq = ?
                """, String.class, digest, owner);
            throw new ResponseStatusException(HttpStatus.GONE, state);
        }
        var link = links.getFirst();
        if (!link.change() && !link.email().equals(member.address())) throw invalid();
        if (auth.legacyAddressInUse(link.email(), owner)) throw conflict();
        if (link.change()) {
            try {
                db.update("""
                    UPDATE user_info SET email = ?, email_normalized = ?, email_verified_at = now(), update_time = now()
                    WHERE seq = ?
                    """, link.email(), link.email(), owner);
            } catch (DuplicateKeyException duplicate) {
                throw conflict();
            }
            db.update("DELETE FROM email_verification_code WHERE email_normalized IN (?, ?)", member.address(), link.email());
            db.update("UPDATE auth_session SET revoked_at = now() WHERE user_seq = ? AND revoked_at IS NULL", owner);
            mail.notifyAfterCommit(member.address(), MailTemplate.changed(link.language()));
        } else {
            db.update("UPDATE user_info SET email_verified_at = COALESCE(email_verified_at, now()), update_time = now() WHERE seq = ?", owner);
        }
        AuditLog.event(link.change() ? "EMAIL_CHANGED" : "EMAIL_VERIFIED", owner, null);
        return link.change();
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID");
    }

    private static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "MANUAL_REVIEW");
    }

    @Scheduled(cron = "0 15 * * * *", zone = "UTC")
    void purge() {
        db.update("DELETE FROM email_verification_link WHERE created_at < now() - interval '24 hours'");
        db.update("DELETE FROM email_verification_code WHERE created_at < now() - interval '24 hours'");
    }
}
