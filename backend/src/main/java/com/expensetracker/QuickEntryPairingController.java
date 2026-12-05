package com.expensetracker;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Apple Pay 自動記帳設定 V2：一鍵連結（不用複製金鑰）。
 * <ol>
 *   <li>POST /api/quick-entry/pair（會員登入）：產生 5 分鐘內有效的一次性配對碼。不會停用現有金鑰。</li>
 *   <li>App 用 shortcuts://run-shortcut 把配對碼交給「ET AutoPay」捷徑（URL 只帶配對碼，不帶金鑰）。</li>
 *   <li>POST /api/quick-entry/activate（捷徑，不需登入）：原子地消耗配對碼，換一把待啟用的 qe_ 記帳金鑰。</li>
 *   <li>捷徑存檔、重新讀出金鑰後 POST /api/quick-entry/confirm：用新金鑰確認；成功才啟用新金鑰、停用舊金鑰。</li>
 *   <li>GET /api/quick-entry/pair/status（會員登入）：App 回到前景時查詢自己的配對狀態，不回傳配對碼或金鑰。</li>
 * </ol>
 * 配對碼與金鑰只存 SHA-256；Log 與活動紀錄不記錄配對碼或金鑰；不回傳一般登入 token。
 */
@RestController
@RequestMapping("/api/quick-entry")
public class QuickEntryPairingController {
    static final String CODE_PREFIX = "etp_";
    static final Pattern CODE = Pattern.compile("etp_[A-Za-z0-9]{32}");
    static final Pattern VERSION = Pattern.compile("[0-9A-Za-z._-]{1,20}");
    /** 配對碼有效時間 */
    static final int CODE_MINUTES = 5;
    /** 交換金鑰後，捷徑必須在這段時間內 confirm，否則待啟用金鑰作廢 */
    static final int CONFIRM_MINUTES = 10;
    /** 每位會員 10 分鐘內最多產生幾次配對碼 */
    static final int PAIR_PER_10_MINUTES = 10;
    /** 每個來源 IP 每分鐘最多呼叫 activate 幾次 */
    static final int ACTIVATE_PER_MINUTE = 20;
    static final String INVALID_CODE = "配對碼無效、已過期或已使用，請回到 Expense Tracker 重新按「一鍵連結我的帳號」";

    private final JdbcTemplate db;
    private final QuickEntryService keys;
    private final ActivityLog activity;
    private final Map<String, long[]> rate = new ConcurrentHashMap<>();

    QuickEntryPairingController(JdbcTemplate db, QuickEntryService keys, ActivityLog activity) {
        this.db = db;
        this.keys = keys;
        this.activity = activity;
    }

    @PostMapping("/pair")
    @Transactional
    Map<String, Object> pair(Authentication auth) {
        long userSeq = LedgerController.owner(auth);
        limit("pair:" + userSeq, 600, PAIR_PER_10_MINUTES, "產生配對碼太頻繁，請稍後再試");
        // 逾時清理：沒確認的舊配對（含待啟用金鑰的雜湊）一天後刪除
        db.update("DELETE FROM quick_entry_pairing WHERE confirmed_at IS NULL AND created_at < now() - interval '1 day'");
        // 同一位會員只保留最新一組可用配對碼
        db.update("UPDATE quick_entry_pairing SET expires_at = now() WHERE user_seq = ? AND consumed_at IS NULL AND expires_at > now()",
            userSeq);
        String id = UUID.randomUUID().toString();
        String code = QuickEntryService.newSecret(CODE_PREFIX);
        Instant expiresAt = Instant.now().plusSeconds(CODE_MINUTES * 60L);
        db.update("INSERT INTO quick_entry_pairing(id, user_seq, code_hash, expires_at) VALUES (?, ?, ?, ?)",
            id, userSeq, QuickEntryService.hash(code), java.sql.Timestamp.from(expiresAt));
        if (activity != null) activity.success(userSeq, "QUICK_ENTRY_PAIRING_CREATED", Map.of());
        return Map.of("pairingId", id, "pairingCode", code, "expiresAt", expiresAt.toString());
    }

    /** 捷徑用配對碼交換記帳金鑰（不需登入；SecurityConfig 放行）。 */
    @PostMapping("/activate")
    @Transactional
    Map<String, Object> activate(@RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        limit("activate:" + (request == null ? "" : request.getRemoteAddr()), 60, ACTIVATE_PER_MINUTE,
            "嘗試太頻繁，請稍後再試");
        String code = body == null ? "" : QuickEntryService.clean(body.get("pairingCode"), 80);
        String version = body == null ? "" : QuickEntryService.clean(body.get("shortcutVersion"), 20);
        if (!CODE.matcher(code).matches()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, INVALID_CODE);
        if (!version.isEmpty() && !VERSION.matcher(version).matches()) version = "";
        String token = QuickEntryService.newSecret(QuickEntryService.PREFIX);
        // 原子消耗：同一個配對碼併發送達時只有一個 UPDATE 會成功
        List<Long> owners = db.query("""
            UPDATE quick_entry_pairing p
               SET consumed_at = now(), shortcut_version = nullif(?, ''),
                   pending_token_hash = ?, pending_token_prefix = ?
             WHERE p.code_hash = ? AND p.consumed_at IS NULL AND p.expires_at > now()
               AND EXISTS (SELECT 1 FROM user_info u WHERE u.seq = p.user_seq AND u.account_status = 'ACTIVE')
            RETURNING p.user_seq
            """, (rs, row) -> rs.getLong(1),
            version, QuickEntryService.hash(token), token.substring(0, 7), QuickEntryService.hash(code));
        if (owners.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, INVALID_CODE);
        if (activity != null) activity.success(owners.get(0), "QUICK_ENTRY_PAIRING_ACTIVATED", Map.of());
        return Map.of("ok", true, "token", token, "confirmPath", "/quick-entry/confirm", "expensePath", "/quick-expense",
            "confirmWithinMinutes", CONFIRM_MINUTES);
    }

    /**
     * 捷徑把金鑰存檔並重新讀出後呼叫：用新金鑰證明存檔成功。成功才把新金鑰寫進 quick_entry_token、停用舊金鑰。
     * 同一把金鑰重複確認回傳成功（捷徑重試不會出錯）。
     */
    @PostMapping("/confirm")
    @Transactional
    Map<String, Object> confirm(@RequestHeader(value = "Authorization", required = false) String authorization) {
        String token = authorization != null && authorization.regionMatches(true, 0, "Bearer ", 0, 7)
            ? authorization.substring(7).trim() : "";
        if (!QuickEntryService.TOKEN.matcher(token).matches())
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "快速記帳金鑰無效");
        String tokenHash = QuickEntryService.hash(token);
        keys.throttle(tokenHash);
        List<Object[]> pending = db.query("""
            SELECT p.id, p.user_seq, p.pending_token_prefix FROM quick_entry_pairing p
            JOIN user_info u ON u.seq = p.user_seq AND u.account_status = 'ACTIVE'
            WHERE p.pending_token_hash = ? AND p.confirmed_at IS NULL
              AND p.consumed_at > now() - make_interval(mins => ?)
            FOR UPDATE OF p
            """, (rs, row) -> new Object[] { rs.getString(1), rs.getLong(2), rs.getString(3) }, tokenHash, CONFIRM_MINUTES);
        long userSeq;
        if (pending.isEmpty()) {
            // 已經確認過（捷徑重試）：金鑰已是有效金鑰就回成功
            userSeq = keys.userFor(authorization);
        } else {
            String pairingId = (String) pending.get(0)[0];
            userSeq = (Long) pending.get(0)[1];
            db.update("UPDATE quick_entry_token SET revoked_at = now() WHERE user_seq = ? AND revoked_at IS NULL", userSeq);
            Long tokenSeq = db.queryForObject("""
                INSERT INTO quick_entry_token(user_seq, token_hash, token_prefix, last_used_at)
                VALUES (?, ?, ?, now()) RETURNING seq
                """, Long.class, userSeq, tokenHash, pending.get(0)[2]);
            db.update("""
                UPDATE quick_entry_pairing SET confirmed_at = now(), token_seq = ?, pending_token_hash = NULL
                WHERE id = ?
                """, tokenSeq, pairingId);
            if (activity != null) activity.success(userSeq, "QUICK_ENTRY_PAIRING_CONFIRMED", Map.of());
        }
        List<String> names = db.query(
            "SELECT coalesce(nullif(trim(nickname), ''), split_part(email_normalized, '@', 1)) FROM user_info WHERE seq = ?",
            (rs, row) -> rs.getString(1), userSeq);
        String who = names.isEmpty() ? "" : " " + names.get(0);
        return Map.of("ok", true, "message", "已連結" + who + " 的 Expense Tracker。下一步：在捷徑 App 設定 Apple Pay 交易自動化");
    }

    /** App 查詢自己某次配對的狀態：PAIRING、ACTIVATED（捷徑已交換、等待確認）、LINKED、EXPIRED、FAILED */
    @GetMapping("/pair/status")
    Map<String, Object> status(Authentication auth, @RequestParam(value = "pairingId", required = false) String pairingId) {
        long userSeq = LedgerController.owner(auth);
        String id = pairingId == null ? "" : pairingId.trim();
        if (id.isEmpty() || id.length() > 36) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "找不到這次配對");
        List<Map<String, Object>> rows = db.query("""
            SELECT expires_at, consumed_at, confirmed_at,
                   (consumed_at IS NULL AND expires_at <= now()) AS expired,
                   (consumed_at IS NOT NULL AND consumed_at <= now() - make_interval(mins => ?)) AS confirm_late
            FROM quick_entry_pairing WHERE id = ? AND user_seq = ?
            """, (rs, row) -> {
                var map = new java.util.LinkedHashMap<String, Object>();
                var confirmed = rs.getTimestamp("confirmed_at");
                String state;
                if (confirmed != null) state = "LINKED";
                else if (rs.getTimestamp("consumed_at") != null) state = rs.getBoolean("confirm_late") ? "FAILED" : "ACTIVATED";
                else state = rs.getBoolean("expired") ? "EXPIRED" : "PAIRING";
                map.put("state", state);
                map.put("confirmedAt", confirmed == null ? null : confirmed.toInstant().toString());
                map.put("expiresAt", rs.getTimestamp("expires_at").toInstant().toString());
                return (Map<String, Object>) map;
            }, CONFIRM_MINUTES, id, userSeq);
        // 別人的配對與不存在的配對同樣回 404，不洩漏是否存在
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "找不到這次配對");
        return rows.get(0);
    }

    private void limit(String key, int windowSeconds, int max, String message) {
        long window = Instant.now().getEpochSecond() / windowSeconds;
        long[] counter = rate.compute(key, (k, old) ->
            old == null || old[0] != window ? new long[] { window, 1 } : new long[] { window, old[1] + 1 });
        if (counter[1] > max) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, message);
        if (rate.size() > 10_000) rate.entrySet().removeIf(entry -> entry.getValue()[0] != window);
    }
}
