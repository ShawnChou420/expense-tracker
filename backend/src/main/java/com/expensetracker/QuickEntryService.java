package com.expensetracker;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Apple Pay 自動記帳（iPhone 捷徑）。
 *
 * <p>快速記帳金鑰和登入 session 完全分開：金鑰只能呼叫 POST /api/quick-expense 新增一筆支出，
 * 不會被 TokenFilter 當成登入（格式不同），拿去打其他 API 一律 401。原文只在產生時回傳一次，資料庫只存 SHA-256。
 */
@Service
public class QuickEntryService {
    static final String PREFIX = "qe_";
    static final Pattern TOKEN = Pattern.compile("qe_[A-Za-z0-9]{32}");
    private static final String ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private static final SecureRandom RANDOM = new SecureRandom();
    /** 每把金鑰每分鐘最多幾次（捷徑正常一筆付款只會送一次） */
    static final int RATE_PER_MINUTE = 10;

    private final JdbcTemplate db;
    private final Map<String, long[]> rate = new ConcurrentHashMap<>();

    QuickEntryService(JdbcTemplate db) {
        this.db = db;
    }

    record IssuedKey(String token, String prefix) {}

    /** 產生新金鑰；同一位會員同時只有一把有效金鑰，舊的立即停用。 */
    @Transactional
    IssuedKey issue(long userSeq) {
        AutoPayDevices.requireVerified(db, userSeq);
        throttle("issue:" + userSeq);
        db.update("UPDATE quick_entry_token SET revoked_at = now() WHERE user_seq = ? AND revoked_at IS NULL", userSeq);
        String token = newSecret(PREFIX);
        String prefix = token.substring(0, 7);
        db.update("INSERT INTO quick_entry_token(user_seq, token_hash, token_prefix) VALUES (?, ?, ?)",
            userSeq, hash(token), prefix);
        return new IssuedKey(token, prefix);
    }

    /** 高強度隨機字串：prefix ＋ 32 個英數字（約 190 bits），用於記帳金鑰與一次性配對碼 */
    static String newSecret(String prefix) {
        StringBuilder builder = new StringBuilder(prefix);
        for (int i = 0; i < 32; i++) builder.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        return builder.toString();
    }

    /**
     * 目前有效金鑰的摘要（不含金鑰本身）與設定狀態 setupState：
     * <ul>
     *   <li>NOT_CONFIGURED：從來沒有金鑰；PAIRING：有進行中的配對；REVOKED：金鑰都已停用</li>
     *   <li>LINKED：有有效金鑰，但沒經過新版捷徑配對確認（舊版或手動設定）</li>
     *   <li>WAITING_FOR_TRANSACTION：捷徑已確認配對，還沒收到這把金鑰之後的 Apple Pay 消費</li>
     *   <li>VERIFIED：這把金鑰產生後已有成功入帳的 Apple Pay 消費</li>
     * </ul>
     * 不用 last_used_at 判斷（失敗的請求也會更新它）。
     */
    Map<String, Object> status(long userSeq) {
        List<Map<String, Object>> rows = db.query("""
            SELECT t.seq, t.token_prefix, t.created_at, t.last_used_at,
                   (SELECT max(p.confirmed_at) FROM quick_entry_pairing p WHERE p.token_seq = t.seq) AS confirmed_at
            FROM quick_entry_token t
            WHERE t.user_seq = ? AND t.revoked_at IS NULL ORDER BY t.created_at DESC LIMIT 1
            """, (rs, row) -> {
                var map = new java.util.LinkedHashMap<String, Object>();
                map.put("active", true);
                map.put("prefix", rs.getString("token_prefix"));
                map.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                var used = rs.getTimestamp("last_used_at");
                map.put("lastUsedAt", used == null ? null : used.toInstant().toString());
                var confirmed = rs.getTimestamp("confirmed_at");
                map.put("confirmedAt", confirmed == null ? null : confirmed.toInstant().toString());
                return (Map<String, Object>) map;
            }, userSeq);
        Map<String, Object> result = rows.isEmpty()
            ? new java.util.LinkedHashMap<>(Map.of("active", false)) : rows.get(0);
        // 最後一次「成功」自動入帳（lastUsedAt 只代表金鑰被使用過，失敗的請求也會更新）
        List<java.sql.Timestamp> last = db.query("""
            SELECT max(create_time) FROM expense_record WHERE user_seq = ? AND record_json->>'source' = 'APPLE_PAY'
            """, (rs, row) -> rs.getTimestamp(1), userSeq);
        java.sql.Timestamp lastEntry = last.isEmpty() ? null : last.get(0);
        result.put("lastEntryAt", lastEntry == null ? null : lastEntry.toInstant().toString());
        Integer open = db.queryForObject("""
            SELECT count(*) FROM quick_entry_pairing WHERE user_seq = ? AND confirmed_at IS NULL
              AND ((consumed_at IS NULL AND expires_at > now())
                OR (consumed_at IS NOT NULL AND consumed_at > now() - interval '10 minutes'))
            """, Integer.class, userSeq);
        boolean pairing = open != null && open > 0;
        result.put("pairingOpen", pairing);
        result.put("setupState", setupState(result, lastEntry, pairing, userSeq));
        return result;
    }

    private String setupState(Map<String, Object> status, java.sql.Timestamp lastEntry, boolean pairing, long userSeq) {
        if (Boolean.TRUE.equals(status.get("active"))) {
            Instant created = Instant.parse(String.valueOf(status.get("createdAt")));
            if (lastEntry != null && !lastEntry.toInstant().isBefore(created)) return "VERIFIED";
            return status.get("confirmedAt") != null ? "WAITING_FOR_TRANSACTION" : "LINKED";
        }
        if (pairing) return "PAIRING";
        Integer ever = db.queryForObject("SELECT count(*) FROM quick_entry_token WHERE user_seq = ?", Integer.class, userSeq);
        return ever != null && ever > 0 ? "REVOKED" : "NOT_CONFIGURED";
    }

    @Transactional
    void revoke(long userSeq) {
        db.update("DELETE FROM quick_entry_pairing WHERE user_seq = ? AND confirmed_at IS NULL", userSeq);
        db.update("UPDATE quick_entry_token SET revoked_at = now() WHERE user_seq = ? AND revoked_at IS NULL", userSeq);
    }

    /** 由 Authorization 標頭找出會員；金鑰格式不對、已停用或帳號停用都回 401。 */
    long userFor(String authorization) {
        String token = authorization != null && authorization.regionMatches(true, 0, "Bearer ", 0, 7)
            ? authorization.substring(7).trim() : "";
        if (!TOKEN.matcher(token).matches())
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "快速記帳金鑰無效");
        String tokenHash = hash(token);
        throttle(tokenHash);
        List<Long> users = db.query("""
            SELECT t.user_seq FROM quick_entry_token t JOIN user_info u ON u.seq = t.user_seq
            WHERE t.token_hash = ? AND t.revoked_at IS NULL AND u.account_status = 'ACTIVE'
            """, (rs, row) -> rs.getLong(1), tokenHash);
        if (users.isEmpty()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "快速記帳金鑰無效或已停用");
        db.update("UPDATE quick_entry_token SET last_used_at = now() WHERE token_hash = ?", tokenHash);
        return users.get(0);
    }

    void throttle(String tokenHash) {
        long minute = Instant.now().getEpochSecond() / 60;
        long[] window = rate.compute(tokenHash, (key, old) ->
            old == null || old[0] != minute ? new long[] { minute, 1 } : new long[] { minute, old[1] + 1 });
        if (window[1] > RATE_PER_MINUTE)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "記帳太頻繁，請稍後再試");
        if (rate.size() > 10_000) rate.entrySet().removeIf(entry -> entry.getValue()[0] != minute);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    // ---- 解析捷徑送來的資料（純函式，方便測試） ----

    private static final Pattern FOREIGN = Pattern.compile(
        "(US|NZ|HK|SG|CA|NT)\\$|€|£|¥|₩|円|\\b(USD|NZD|EUR|GBP|JPY|TWD|HKD|SGD|CAD|KRW|CNY|RMB)\\b"
            + "|美元|美金|日圓|日元|歐元|英鎊|台幣|臺幣|人民幣|韓元|港幣|港元|紐幣|紐西蘭元|新加坡元|加幣",
        Pattern.CASE_INSENSITIVE);

    /** 看起來不是澳幣（例如 US$、€、JPY），需要使用者確認金額。 */
    static boolean looksForeign(Object amount) {
        return amount instanceof String text && FOREIGN.matcher(text).find();
    }

    /**
     * 金額轉成整數 cents：接受 12.5、"$12.50"、"A$1,234.00"、"AU$ 9"、"12.50 AUD"、"12.50 澳元"。
     * 負數、0、超過 99,999.99 或看不懂都回 400。
     */
    static long parseAmountCents(Object value) {
        String text = value == null ? "" : String.valueOf(value).trim();
        if (text.length() > 48) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "無效金額");
        String cleaned = text.replace(' ', ' ').trim()
            .replaceFirst("(?i)^(?:AUD|AU?\\$|\\$)\\s*", "")
            .replaceFirst("(?i)\\s*(?:AUD|澳元|澳幣|澳币)$", "");
        if (!cleaned.matches("(?:\\d{1,5}|\\d{1,2},\\d{3})(?:\\.\\d+)?"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "無效金額");
        cleaned = cleaned.replace(",", "");
        long cents = new BigDecimal(cleaned).multiply(BigDecimal.valueOf(100))
            .setScale(0, RoundingMode.HALF_UP).longValueExact();
        if (cents <= 0 || cents > 9_999_999)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "金額必須大於 0 且不超過 99,999.99");
        return cents;
    }

    /** 依商家名稱猜分類，回傳 {group, category}（對應前端 EXPENSE_GROUPS）；認不得就是其他。 */
    static String[] categorize(String merchant) {
        String name = merchant == null ? "" : merchant.toLowerCase(Locale.ROOT);
        if (matches(name, "woolworths", "woolies", "coles", "aldi", "iga", "foodworks", "harris farm", "costco", "spudshed"))
            return new String[] { "FOOD", "GROCERIES" };
        if (matches(name, "bp", "ampol", "shell", "7-eleven", "7 eleven", "caltex", "metro petroleum", "united petroleum",
            "puma energy", "liberty", "speedway", "eg fuel", "mobil"))
            return new String[] { "TRANSPORT", "FUEL" };
        if (matches(name, "cafe", "café", "coffee", "starbucks", "gloria jean", "zarraffa", "muzz buzz"))
            return new String[] { "FOOD", "COFFEE" };
        if (matches(name, "mcdonald", "kfc", "subway", "hungry jack", "domino", "pizza", "grill'd", "guzman",
            "red rooster", "oporto", "nando", "sushi", "restaurant", "kebab", "bakery", "noodle"))
            return new String[] { "FOOD", "DINING" };
        if (matches(name, "kmart", "big w", "target", "jb hi-fi", "jb hifi", "bunnings", "officeworks", "chemist warehouse",
            "priceline", "amazon", "temu", "shein"))
            return new String[] { "LIFE", "SHOPPING" };
        if (matches(name, "transport for nsw", "opal", "uber", "didi", "ola ", "translink", "myki", "nsw trainlink"))
            return new String[] { "TRANSPORT", "TRANSIT" };
        if (matches(name, "telstra", "optus", "vodafone", "boost mobile", "amaysim", "lebara"))
            return new String[] { "LIFE", "PHONE" };
        if (matches(name, "anytime fitness", "snap fitness", "plus fitness", "jetts", "fitness first", "gym"))
            return new String[] { "LIFE", "FITNESS" };
        // 旅遊（生活／旅遊）：渡輪與航空。日常大眾運輸仍走上面的 TRANSIT。
        if (matches(name, "spirit of tasmania", "spirit of tas", "tt-line", "tt line", "qantas", "jetstar",
            "virgin australia", "virgin aus", "tigerair", "tiger airways", "rex airlines", "regional express", "bonza",
            "link airways") || virginAirline(name))
            return new String[] { "LIFE", "TRAVEL" };
        return new String[] { "OTHER", "OTHER" };
    }

    /** 「Virgin」常是維珍澳洲航空；Virgin Mobile／Virgin Active 不要算成旅遊。 */
    private static boolean virginAirline(String name) {
        if (name.contains("virgin mobile") || name.contains("virgin active")) return false;
        return name.equals("virgin") || name.startsWith("virgin ") || name.contains(" virgin");
    }

    /**
     * 近期自動記帳（舊捷徑與新 AutoPay 都把 source 寫成 APPLE_PAY）。
     * 同一會員、同金額、正規化後同一商家，在時間窗內視為同一筆。手動記帳的 source 不是 APPLE_PAY，不會被擋。
     * @return 已存在的 client_id；沒有就 null
     */
    static String findRecentAutoExpense(JdbcTemplate db, long userSeq, long amountCents, String merchant, int windowSeconds) {
        String wanted = MerchantCategoryRuleController.merchantKey(merchant);
        List<String[]> rows = db.query("""
            SELECT client_id, coalesce(record_json->>'merchant', ''), coalesce(record_json->>'title', '')
            FROM expense_record
            WHERE user_seq = ? AND amount_cents = ? AND record_json->>'source' = 'APPLE_PAY'
              AND create_time > now() - (? * interval '1 second')
            ORDER BY create_time DESC
            LIMIT 8
            """, (rs, row) -> new String[] { rs.getString(1), rs.getString(2), rs.getString(3) },
            userSeq, amountCents, windowSeconds);
        for (String[] row : rows) {
            String label = row[1] == null || row[1].isBlank() ? row[2] : row[1];
            if (MerchantCategoryRuleController.merchantKey(label).equals(wanted)) return row[0];
        }
        return null;
    }

    private static boolean matches(String name, String... keywords) {
        for (String keyword : keywords) {
            // 短關鍵字（bp、iga）要是獨立的字，避免誤判（例如 "bpm"）
            if (keyword.length() <= 3) {
                if (Pattern.compile("(^|[^a-z])" + Pattern.quote(keyword) + "([^a-z]|$)").matcher(name).find()) return true;
            } else if (name.contains(keyword)) return true;
        }
        return false;
    }

    /** 保留換行的清理（交易文字需要分行解析）：去掉其他控制字元 */
    static String cleanText(Object value, int max) {
        String text = value == null ? "" : String.valueOf(value).replace("\r\n", "\n")
            .replaceAll("[\\p{Cntrl}&&[^\\n]]", " ").trim();
        return abbreviate(text, max);
    }

    static String clean(Object value, int max) {
        String text = value == null ? "" : String.valueOf(value).replaceAll("[\\p{Cntrl}]", " ").replaceAll("\\s+", " ").trim();
        return abbreviate(text, max);
    }

    private static String abbreviate(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max);
    }
}
