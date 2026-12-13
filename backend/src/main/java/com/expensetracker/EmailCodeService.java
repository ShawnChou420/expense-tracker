package com.expensetracker;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Legacy SMTP registration and password recovery. One code per purpose, five attempts, ten minutes. */
@Service
public class EmailCodeService {
    enum Purpose { REGISTER, RESET_PASSWORD }

    static final int CODE_TTL_MINUTES = 10;
    static final int RESEND_SECONDS = 60;
    static final int MAX_PER_HOUR = 5;
    static final int MAX_ATTEMPTS = 5;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate db;
    private final MailService mail;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();

    EmailCodeService(JdbcTemplate db, MailService mail) {
        this.db = db;
        this.mail = mail;
    }

    static String newCode() {
        return String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
    }

    static String hash(Purpose purpose, String email, String code) {
        return AuthService.hash(purpose + ":" + email + ":" + code);
    }

    @Transactional
    void request(String email, Purpose purpose, String locale) {
        if (!mail.enabled() || (purpose == Purpose.REGISTER && !mail.registrationCodeRequired()))
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email 驗證尚未啟用");
        var members = db.queryForList("SELECT account_status FROM user_info WHERE email_normalized = ? FOR UPDATE",
            String.class, email);
        boolean registration = purpose == Purpose.REGISTER;
        if (registration && !members.isEmpty())
            throw new ResponseStatusException(HttpStatus.CONFLICT, "這個 Email 已經註冊過，請直接登入；忘記密碼可以重設");
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 8))",
            (rs, row) -> true, purpose.name() + ":" + email);
        boolean limited = Boolean.TRUE.equals(db.queryForObject("""
            SELECT count(*) >= ? OR COALESCE(max(created_at) > now() - interval '60 seconds', false)
            FROM email_verification_code WHERE email_normalized = ? AND purpose = ?
               AND created_at > now() - interval '1 hour'
            """, Boolean.class, MAX_PER_HOUR, email, purpose.name()));
        if (limited) throw EmailRateLimit.limited();

        // Reset requests take the same hashing and database path regardless of whether a member exists.
        boolean deliver = registration || (members.size() == 1 && "ACTIVE".equals(members.getFirst()));
        String code = newCode();
        db.update("UPDATE email_verification_code SET consumed_at = now() "
            + "WHERE email_normalized = ? AND purpose = ? AND consumed_at IS NULL", email, purpose.name());
        Long id = db.queryForObject("""
            INSERT INTO email_verification_code(email_normalized, purpose, code_hash, expires_at, consumed_at)
              VALUES (?, ?, ?, now() + interval '10 minutes', CASE WHEN ? THEN NULL ELSE now() END) RETURNING id
            """, Long.class, email, purpose.name(), encoder.encode(hash(purpose, email, code)), deliver);
        if (!deliver) return;
        mail.submit(UUID.randomUUID(), email, MailTemplate.code(locale, registration, code, mail.loopbackMailpit()),
            () -> Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM email_verification_code WHERE id = ? AND consumed_at IS NULL AND expires_at > now())
                """, Boolean.class, id)),
            provider -> {
                if (provider == null) db.update("UPDATE email_verification_code SET consumed_at = now() WHERE id = ?", id);
            });
    }

    /** Keep failed counters when the enclosing registration/reset transaction aborts on an invalid code. */
    static class CodeRefused extends ResponseStatusException {
        CodeRefused() { super(HttpStatus.BAD_REQUEST, "驗證碼不正確或已失效，請檢查或重新寄送"); }
    }

    void verify(String email, Purpose purpose, String code) {
        if (code == null || !code.trim().matches("\\d{6}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請輸入信中的 6 位數驗證碼");
        if (purpose == Purpose.RESET_PASSWORD) {
            // Same lock order as password/email changes. A code cannot reset a different owner's password.
            db.queryForList("SELECT seq FROM user_info WHERE email_normalized = ? FOR UPDATE", Long.class, email);
        }
        record Row(long id, String hash, int attempts, boolean active) {}
        var rows = db.query("""
            SELECT id, code_hash, attempts, consumed_at IS NULL AND expires_at > clock_timestamp() AS active
              FROM email_verification_code
             WHERE email_normalized = ? AND purpose = ? ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE
            """, (rs, row) -> new Row(rs.getLong(1), rs.getString(2).strip(), rs.getInt(3), rs.getBoolean(4)),
            email, purpose.name());
        if (rows.isEmpty()) throw new CodeRefused();
        var row = rows.getFirst();
        if (row.attempts() >= MAX_ATTEMPTS) throw new CodeRefused();
        String digest = hash(purpose, email, code.trim());
        // V8 CHAR(64) also fits a 60-char bcrypt hash. Legacy hashes naturally expire within ten minutes.
        boolean matches = row.hash().startsWith("$2") ? encoder.matches(digest, row.hash())
            : MessageDigest.isEqual(digest.getBytes(StandardCharsets.UTF_8), row.hash().getBytes(StandardCharsets.UTF_8));
        if (!row.active() || !matches) {
            db.update("UPDATE email_verification_code SET attempts = attempts + 1 WHERE id = ?", row.id());
            throw new CodeRefused();
        }
        int updated = db.update("""
            UPDATE email_verification_code SET consumed_at = now()
             WHERE id = ? AND consumed_at IS NULL AND expires_at > clock_timestamp() AND attempts < ?
            """, row.id(), MAX_ATTEMPTS);
        if (updated != 1) throw new CodeRefused();
    }
}
