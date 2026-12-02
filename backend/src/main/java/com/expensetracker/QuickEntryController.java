package com.expensetracker;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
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

    @PostMapping("/quick-expense")
    @Transactional
    Map<String, Object> quickExpense(@RequestHeader(value = "Authorization", required = false) String authorization,
                                     @RequestBody(required = false) Map<String, Object> body) {
        long userSeq = keys.userFor(authorization);
        if (body == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少付款資料");
        long amountCents = QuickEntryService.parseAmountCents(body.get("amount"));
        String merchant = QuickEntryService.clean(body.get("merchant"), 120);
        String card = QuickEntryService.clean(body.get("card"), 60);
        boolean foreign = QuickEntryService.looksForeign(body.get("amount"));
        LocalDate date = body.get("date") == null
            ? LocalDate.now(DEFAULT_ZONE) : LocalDay.parse(body.get("date"), "date");
        String label = merchant.isEmpty() ? "Apple Pay" : merchant;

        // 捷徑偶爾會重跑：同金額、同商家在 2 分鐘內再送來，回傳先前那筆
        List<String> recent = db.query("""
            SELECT client_id FROM expense_record
            WHERE user_seq = ? AND amount_cents = ? AND record_json->>'source' = 'APPLE_PAY'
              AND coalesce(record_json->>'merchant', '') = ?
              AND create_time > now() - (? * interval '1 second')
            ORDER BY create_time DESC LIMIT 1
            """, (rs, row) -> rs.getString(1), userSeq, amountCents, merchant, DUPLICATE_WINDOW_SECONDS);
        String message = "已記帳 " + formatAud(amountCents) + " " + label;
        if (!recent.isEmpty()) return Map.of("ok", true, "duplicate", true, "id", recent.get(0), "message", message);

        String[] category = QuickEntryService.categorize(merchant);
        String id = "applepay-" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        String now = Instant.now().toString();
        Map<String, Object> record = new HashMap<>();
        record.put("id", id);
        record.put("date", date.toString());
        record.put("amountCents", amountCents);
        record.put("group", category[0]);
        record.put("category", category[1]);
        record.put("title", label);
        record.put("note", foreign
            ? "可能是外幣，原始金額：" + QuickEntryService.clean(body.get("amount"), 40)
            : (card.isEmpty() ? "" : "Apple Pay · " + card));
        record.put("frequency", "NONE");
        record.put("intervalDays", null);
        record.put("endDate", null);
        record.put("status", "PAID");
        record.put("paidDates", List.of());
        record.put("createdAt", now);
        record.put("updatedAt", now);
        record.put("source", "APPLE_PAY");
        record.put("needsReview", true);
        record.put("merchant", merchant);
        record.put("card", card);
        ledger.saveExpense(new UsernamePasswordAuthenticationToken(userSeq, null, List.of()), id, record);
        if (activity != null)
            activity.success(userSeq, "QUICK_EXPENSE_CREATED", Map.of("category", category[1], "foreign", foreign));
        return Map.of("ok", true, "duplicate", false, "id", id, "message", message);
    }

    static String formatAud(long cents) {
        return String.format(java.util.Locale.ROOT, "$%d.%02d", cents / 100, cents % 100);
    }
}
