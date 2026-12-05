package com.expensetracker;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * 個人商家分類記憶（merchant_category_rule）：只影響之後的 Apple Pay 自動記帳，不回溯修改歷史支出。
 * 每條規則只屬於登入的會員；owner 一律取自驗證身分。
 */
@RestController
@RequestMapping("/api/merchant-category-rules")
public class MerchantCategoryRuleController {
    /** 每位會員最多幾條規則，避免無限成長 */
    static final int MAX_RULES = 500;

    private final JdbcTemplate db;
    private final ActivityLog activity;

    MerchantCategoryRuleController(JdbcTemplate db, ActivityLog activity) {
        this.db = db;
        this.activity = activity;
    }

    @GetMapping
    List<Map<String, Object>> list(Authentication auth) {
        return db.query("""
            SELECT seq, merchant_label, group_code, category_code, updated_at FROM merchant_category_rule
            WHERE user_seq = ? ORDER BY updated_at DESC
            """, (rs, row) -> Map.<String, Object>of(
                "id", rs.getLong("seq"),
                "merchant", rs.getString("merchant_label"),
                "group", rs.getString("group_code"),
                "category", rs.getString("category_code"),
                "updatedAt", rs.getTimestamp("updated_at").toInstant().toString()), LedgerController.owner(auth));
    }

    /** 新增或更新一條規則（同一商家只保留一條） */
    @PutMapping
    Map<String, Object> save(Authentication auth, @RequestBody(required = false) Map<String, Object> body) {
        long userSeq = LedgerController.owner(auth);
        if (body == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少規則內容");
        String label = QuickEntryService.clean(body.get("merchant"), 120);
        String key = merchantKey(label);
        if (key.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "缺少商家名稱");
        String category = QuickEntryService.clean(body.get("category"), 30);
        String group = QuickEntryService.clean(body.get("group"), 30);
        if (!group.equals(QuickExpenseParser.CATEGORY_GROUPS.get(category)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "無效的分類");
        Integer count = db.queryForObject("SELECT count(*) FROM merchant_category_rule WHERE user_seq = ? AND merchant_key <> ?",
            Integer.class, userSeq, key);
        if (count != null && count >= MAX_RULES)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "商家分類規則最多 " + MAX_RULES + " 條");
        db.update("""
            INSERT INTO merchant_category_rule(user_seq, merchant_key, merchant_label, group_code, category_code)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (user_seq, merchant_key) DO UPDATE SET merchant_label = EXCLUDED.merchant_label,
              group_code = EXCLUDED.group_code, category_code = EXCLUDED.category_code, updated_at = now()
            """, userSeq, key, label, group, category);
        if (activity != null) activity.success(userSeq, "MERCHANT_RULE_SAVED", Map.of("category", category));
        return Map.of("merchant", label, "group", group, "category", category);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(Authentication auth, @PathVariable long id) {
        db.update("DELETE FROM merchant_category_rule WHERE user_seq = ? AND seq = ?", LedgerController.owner(auth), id);
    }

    /** Apple Pay 自動記帳時查這位會員的規則；沒有就 empty */
    static Optional<String[]> lookup(JdbcTemplate db, long userSeq, String merchant) {
        String key = merchantKey(merchant);
        if (key.isEmpty()) return Optional.empty();
        List<String[]> rows = db.query(
            "SELECT group_code, category_code FROM merchant_category_rule WHERE user_seq = ? AND merchant_key = ?",
            (rs, row) -> new String[] { rs.getString(1), rs.getString(2) }, userSeq, key);
        if (rows == null || rows.isEmpty()) return Optional.empty();
        String[] rule = rows.get(0);
        // 分類表若之後調整，失效的規則就略過，改用一般判斷
        return rule[0].equals(QuickExpenseParser.CATEGORY_GROUPS.get(rule[1])) ? Optional.of(rule) : Optional.empty();
    }

    /** 已知連鎖品牌：分店名稱、門市代碼不同也視為同一間（例如「WOOLWORTHS 1234 GRIFFITH」→ woolworths） */
    private static final List<String> CHAINS = List.of(
        "woolworths", "coles", "aldi", "harris farm", "costco", "kmart", "big w", "bunnings", "officeworks",
        "jb hi-fi", "chemist warehouse", "priceline", "mcdonald's", "mcdonalds", "hungry jack's", "hungry jacks",
        "starbucks", "gloria jean's", "ampol", "caltex", "7-eleven", "anytime fitness");

    /**
     * 商家名稱正規化：小寫、空白合併；已知連鎖品牌統一成品牌名。
     * 未知商家只做大小寫與空白處理，不刪改名稱內容。
     */
    static String merchantKey(String merchant) {
        String text = merchant == null ? "" : merchant.replace(' ', ' ').trim().replaceAll("\\s+", " ")
            .toLowerCase(Locale.ROOT).replace('’', '\'');
        if (text.length() > 120) text = text.substring(0, 120);
        for (String chain : CHAINS) {
            if (text.equals(chain) || text.startsWith(chain + " ") || text.contains(" " + chain + " ")
                || text.endsWith(" " + chain))
                return chain.replace("'", "");
        }
        return text;
    }
}
