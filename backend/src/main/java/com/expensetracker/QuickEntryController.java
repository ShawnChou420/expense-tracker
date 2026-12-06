package com.expensetracker;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Apple Pay 自動記帳。
 * <ul>
 *   <li>/api/quick-entry-token：會員在 App 裡產生、查看、停用金鑰（一般登入驗證）。</li>
 *   <li>/api/quick-expense：iPhone 捷徑用金鑰新增一筆「待確認」支出（不走登入，SecurityConfig 放行，由這裡驗證金鑰）。</li>
 * </ul>
 */
@RestController
@RequestMapping("/api")
public class QuickEntryController {
    /** 預設用雪梨日期（使用者在 NSW）；捷徑也可以自己帶 date */
    static final ZoneId DEFAULT_ZONE = ZoneId.of("Australia/Sydney");
    /** 同一筆在這段時間內重送，不重複新增 */
    static final int DUPLICATE_WINDOW_SECONDS = 120;

    private final QuickEntryService keys;
    private final LedgerController ledger;
    private final JdbcTemplate db;
    private final ActivityLog activity;

    QuickEntryController(QuickEntryService keys, LedgerController ledger, JdbcTemplate db, ActivityLog activity) {
        this.keys = keys;
        this.ledger = ledger;
        this.db = db;
        this.activity = activity;
    }

    @PostMapping("/quick-entry-token")
    Map<String, Object> issue(Authentication auth) {
        long userSeq = LedgerController.owner(auth);
        var issued = keys.issue(userSeq);
        if (activity != null) activity.success(userSeq, "QUICK_ENTRY_KEY_ISSUED", Map.of());
        return Map.of("token", issued.token(), "prefix", issued.prefix(), "path", "/quick-expense");
    }

    @GetMapping("/quick-entry-token")
    Map<String, Object> status(Authentication auth) {
        return keys.status(LedgerController.owner(auth));
    }

    @DeleteMapping("/quick-entry-token")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(Authentication auth) {
        long userSeq = LedgerController.owner(auth);
        keys.revoke(userSeq);
        if (activity != null) activity.success(userSeq, "QUICK_ENTRY_KEY_REVOKED", Map.of());
    }

    /**
     * 捷徑「連結我的帳號」時確認金鑰有效：不新增任何資料，只回一句給捷徑顯示的訊息。
     * 會更新 last_used_at，讓帳號頁看得到已連結。
     */
    @GetMapping("/quick-expense/ping")
    Map<String, Object> ping(@RequestHeader(value = "Authorization", required = false) String authorization) {
        long userSeq = keys.userFor(authorization);
        List<String> names = db.query(
            "SELECT coalesce(nullif(trim(nickname), ''), split_part(email_normalized, '@', 1)) FROM user_info WHERE seq = ?",
            (rs, row) -> rs.getString(1), userSeq);
        String who = names.isEmpty() ? "" : " " + names.get(0);
        return Map.of("ok", true, "message", "已連結" + who + " 的 Expense Tracker，之後用 Apple Pay 付款會自動記帳");
    }

    /** 外幣或無法安全入帳的資料：明確拒絕，不污染 AUD 預算 */
    static final HttpStatusCode UNPROCESSABLE = HttpStatusCode.valueOf(422);

    @PostMapping("/quick-expense")
    @Transactional
    Map<String, Object> quickExpense(@RequestHeader(value = "Authorization", required = false) String authorization,
                                     @RequestBody(required = false) Map<String, Object> body) {
        long userSeq = keys.userFor(authorization);
        if (body == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少付款資料");

        // 1. 交易文字（選填）：只接受已確認的格式，原文只用來解析、不儲存。
        //    欄位名稱 rawText；自己做的「收到 CommBank 通知」捷徑常用 text，兩個都接受（rawText 優先）
        String rawText = firstNonEmpty(QuickEntryService.cleanText(body.get("rawText"), 1000),
            QuickEntryService.cleanText(body.get("text"), 1000));
        var fromText = QuickExpenseParser.parse(rawText).orElse(null);
        Object amountField = body.get("amount");
        boolean hasAmountField = amountField != null && !String.valueOf(amountField).isBlank();
        if (!hasAmountField && fromText == null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                rawText.isEmpty() ? "缺少金額" : "不支援的交易文字格式，無法判斷金額");

        // 2. 幣別：已確認不是澳幣就拒絕（目前沒有換算金額，不能當 AUD 入帳）
        String currency = QuickEntryService.clean(body.get("currency"), 10).toUpperCase(java.util.Locale.ROOT);
        if (!currency.isEmpty() && !currency.equals("AUD"))
            throw new ResponseStatusException(UNPROCESSABLE, "偵測到外幣（" + currency + "），請改用外幣帳本手動記錄");
        if (hasAmountField && QuickEntryService.looksForeign(amountField))
            throw new ResponseStatusException(UNPROCESSABLE, "偵測到外幣金額，請改用外幣帳本手動記錄");

        // 3. 金額：結構化欄位優先；和文字解析不一致就不入帳
        long amountCents = hasAmountField ? QuickEntryService.parseAmountCents(amountField) : fromText.amountCents();
        if (fromText != null && hasAmountField && fromText.amountCents() != amountCents)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "交易金額與交易文字不一致，未記帳");

        String merchant = firstNonEmpty(QuickEntryService.clean(body.get("merchant"), 120),
            fromText == null ? "" : QuickEntryService.clean(fromText.merchant(), 120));
        String location = firstNonEmpty(QuickEntryService.clean(body.get("merchantLocation"), 120),
            fromText == null ? "" : QuickEntryService.clean(fromText.merchantLocation(), 120));
        String hint = firstNonEmpty(QuickEntryService.clean(body.get("categoryHint"), 60),
            fromText == null ? "" : fromText.categoryHint());
        String card = QuickEntryService.clean(body.get("card"), 60);
        String transactionId = QuickEntryService.clean(body.get("transactionId"), 100);
        OffsetDateTime transactionAt = parseTransactionAt(body.get("transactionAt"));
        LocalDate date = body.get("date") != null ? LocalDay.parse(body.get("date"), "date")
            : transactionAt != null ? transactionAt.atZoneSameInstant(DEFAULT_ZONE).toLocalDate()
            : LocalDate.now(DEFAULT_ZONE);
        String label = merchant.isEmpty() ? "Apple Pay" : merchant;
        String message = "已記帳 " + formatAud(amountCents) + " " + label;

        // 4. 防重複：同一位會員的請求依序處理，避免同時重送各新增一筆
        db.queryForList("SELECT pg_advisory_xact_lock(?)", lockKey(userSeq, transactionId));
        String id;
        if (!transactionId.isEmpty()) {
            // 有交易識別碼：紀錄 ID 由識別碼決定（expense_record 的 user_seq + client_id 唯一），重送永遠對到同一筆
            id = "applepay-" + QuickEntryService.hash(transactionId).substring(0, 20);
            List<Object[]> existing = db.query("""
                SELECT amount_cents, coalesce(record_json->>'merchant', '') FROM expense_record
                WHERE user_seq = ? AND client_id = ?
                """, (rs, row) -> new Object[] { rs.getLong(1), rs.getString(2) }, userSeq, id);
            if (!existing.isEmpty()) {
                Object[] row = existing.get(0);
                if ((Long) row[0] != amountCents || !merchant.equals(row[1]))
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "同一個交易識別碼送來不同的交易內容，未記帳");
                return Map.of("ok", true, "duplicate", true, "id", id, "message", message);
            }
        } else {
            // 舊版捷徑沒有識別碼：同金額、同商家在 2 分鐘內再送來，回傳先前那筆。
            // 已知限制：2 分鐘內兩筆真的同金額、同商家的消費也會被當成重送。
            List<String> recent = db.query("""
                SELECT client_id FROM expense_record
                WHERE user_seq = ? AND amount_cents = ? AND record_json->>'source' = 'APPLE_PAY'
                  AND coalesce(record_json->>'merchant', '') = ?
                  AND create_time > now() - (? * interval '1 second')
                ORDER BY create_time DESC LIMIT 1
                """, (rs, row) -> rs.getString(1), userSeq, amountCents, merchant, DUPLICATE_WINDOW_SECONDS);
            if (!recent.isEmpty()) return Map.of("ok", true, "duplicate", true, "id", recent.get(0), "message", message);
            id = "applepay-" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        }

        // 5. 分類：使用者自己的商家規則 → 來源分類提示 → 商家關鍵字 → 其他
        var ruled = MerchantCategoryRuleController.lookup(db, userSeq, merchant);
        var hinted = ruled.isPresent() ? java.util.Optional.<String[]>empty() : QuickExpenseParser.mapCategoryHint(hint);
        String[] category = ruled.or(() -> hinted).orElseGet(() -> QuickEntryService.categorize(merchant));
        String categorySource = ruled.isPresent() ? "MERCHANT_RULE" : hinted.isPresent() ? "HINT"
            : "OTHER".equals(category[1]) ? "DEFAULT" : "KEYWORD";

        String now = Instant.now().toString();
        Map<String, Object> record = new HashMap<>();
        record.put("id", id);
        record.put("date", date.toString());
        record.put("amountCents", amountCents);
        record.put("group", category[0]);
        record.put("category", category[1]);
        record.put("title", label);
        // 備註只放使用者自己的文字（和手動記帳相同）；卡片另存在 card 欄位
        record.put("note", "");
        record.put("frequency", "NONE");
        record.put("intervalDays", null);
        record.put("endDate", null);
        record.put("status", "PAID");
        record.put("paidDates", List.of());
        record.put("createdAt", now);
        record.put("updatedAt", now);
        record.put("source", "APPLE_PAY");
        record.put("paymentMethod", "APPLE_PAY");
        record.put("currency", "AUD");
        record.put("categorySource", categorySource);
        // 正常交易直接入帳，不需要人工確認
        record.put("needsReview", false);
        record.put("merchant", merchant);
        record.put("card", card);
        if (!location.isEmpty()) record.put("merchantLocation", location);
        if (transactionAt != null) record.put("transactionAt", transactionAt.toString());
        if (!transactionId.isEmpty()) record.put("transactionId", transactionId);
        ledger.saveExpense(new UsernamePasswordAuthenticationToken(userSeq, null, List.of()), id, record);
        if (activity != null)
            activity.success(userSeq, "QUICK_EXPENSE_CREATED", Map.of("category", category[1],
                "categorySource", categorySource, "text", fromText != null, "txId", !transactionId.isEmpty()));
        return Map.of("ok", true, "duplicate", false, "id", id, "message", message);
    }

    /** ISO 8601 交易時間（可帶時區）；沒有時區時視為雪梨時間 */
    static OffsetDateTime parseTransactionAt(Object value) {
        String text = value == null ? "" : String.valueOf(value).trim();
        if (text.isEmpty()) return null;
        try {
            return OffsetDateTime.parse(text);
        } catch (DateTimeParseException ignored) {
            try {
                return LocalDateTime.parse(text).atZone(DEFAULT_ZONE).toOffsetDateTime();
            } catch (DateTimeParseException exception) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "transactionAt 必須是 ISO 8601 時間");
            }
        }
    }

    /** 同一位會員（有識別碼時再加上識別碼）的交易鎖 */
    static long lockKey(long userSeq, String transactionId) {
        String hash = QuickEntryService.hash("quick-expense:" + userSeq + ":" + transactionId);
        return Long.parseUnsignedLong(hash.substring(0, 15), 16);
    }

    private static String firstNonEmpty(String first, String second) {
        return first.isEmpty() ? second : first;
    }

    static String formatAud(long cents) {
        return String.format(java.util.Locale.ROOT, "$%d.%02d", cents / 100, cents % 100);
    }
}
