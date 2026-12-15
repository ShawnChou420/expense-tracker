package com.expensetracker;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

/** All reads and conditional claims here run in the caller's account transaction. */
final class GoogleAccountStore {
    record Member(long seq, String email, boolean verified, String sub, String status) {
        void requireActive() {
            if (!"ACTIVE".equals(status))
                throw new GoogleAuthError(HttpStatus.FORBIDDEN, "ACCOUNT_DISABLED", "這個帳號已停用，如有疑問請聯絡我們");
        }
        @Override public String toString() { return "Member[redacted]"; }
    }

    private static final String SELECT = """
        SELECT seq, email_normalized, email_verified_at IS NOT NULL AS verified, google_sub, account_status
          FROM user_info
        """;
    private static final RowMapper<Member> MEMBER = (rs, row) -> new Member(rs.getLong("seq"),
        rs.getString("email_normalized"), rs.getBoolean("verified"), rs.getString("google_sub"),
        rs.getString("account_status"));
    private final JdbcTemplate db;

    GoogleAccountStore(JdbcTemplate db) {
        this.db = db;
    }

    void lock(String email, String sub) {
        // Consistent order even when the same subject presents a different email address.
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 30))", (rs, row) -> true, email);
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 31))", (rs, row) -> true, sub);
    }

    Member bySubject(String sub) {
        return db.query(SELECT + "WHERE google_sub = ? FOR UPDATE", MEMBER, sub).stream().findFirst().orElse(null);
    }

    Member byEmail(String email) {
        return db.query(SELECT + "WHERE email_normalized = ? FOR UPDATE", MEMBER, email).stream().findFirst().orElse(null);
    }

    Member owner(long owner) {
        return db.query(SELECT + "WHERE seq = ? FOR UPDATE", MEMBER, owner).stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "無法使用這個帳號"));
    }

    boolean linked(String sub) {
        return Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM user_info WHERE google_sub = ?)", Boolean.class, sub));
    }

    void claim(long owner, String sub, String email) {
        int changed = db.update("""
            UPDATE user_info SET google_sub = ?,
                   email_verified_at = CASE WHEN email_normalized = ?
                       THEN COALESCE(email_verified_at, now()) ELSE email_verified_at END,
                   update_time = now()
            WHERE seq = ? AND google_sub IS NULL AND account_status = 'ACTIVE'
            """, sub, email, owner);
        if (changed != 1)
            throw new GoogleAuthError(HttpStatus.CONFLICT, "GOOGLE_ACCOUNT_MISMATCH", "帳號狀態已變更，請重新登入");
    }

    long create(String email, GoogleIdentity identity) {
        return db.queryForObject("""
            INSERT INTO user_info(user_id, email, email_normalized, password_hash, google_sub, auth_provider,
                                  email_verified_at, nickname)
            VALUES (?, ?, ?, NULL, ?, 'GOOGLE', now(), ?) RETURNING seq
            """, Long.class, UUID.randomUUID().toString(), email, email, identity.sub(), nickname(identity.name()));
    }

    static String nickname(String name) {
        try {
            return AccountController.normalizeNickname(name);
        } catch (ResponseStatusException invalid) {
            return null;
        }
    }

    boolean canDelete(long owner, String sub, String tokenHash, Instant issued) {
        // iat is issuance time, not proof of an interactive password challenge. In addition to
        // a new button flow, require a credential issued strictly after this session started.
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(
                SELECT 1 FROM user_info u JOIN auth_session s ON s.user_seq = u.seq
                WHERE u.seq = ? AND u.google_sub = ? AND u.password_hash IS NULL AND u.account_status = 'ACTIVE'
                  AND s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > now() AND s.created_at < ?
                FOR UPDATE OF u
            )
            """, Boolean.class, owner, sub, tokenHash, Timestamp.from(issued)));
    }
}
