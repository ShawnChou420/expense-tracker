package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;

/** 個人商家分類記憶：正規化、驗證、會員隔離，以及自動記帳的分類優先順序。 */
class MerchantCategoryRuleTest {
    private static final String KEY = "qe_" + "A".repeat(16) + "b".repeat(16);

    private static UsernamePasswordAuthenticationToken member(long seq) {
        return new UsernamePasswordAuthenticationToken(seq, null, List.of());
    }

    @Test
    void normalizesCaseSpacesAndKnownChainsOnly() {
        assertEquals("woolworths", MerchantCategoryRuleController.merchantKey("WOOLWORTHS 1234 GRIFFITH"));
        assertEquals("woolworths", MerchantCategoryRuleController.merchantKey("Woolworths"));
        assertEquals("mcdonalds", MerchantCategoryRuleController.merchantKey("McDonald’s Griffith"));
        assertEquals("bean cafe griffith", MerchantCategoryRuleController.merchantKey("  Bean   Cafe Griffith "));
        // 未知商家不刪改內容，只處理大小寫與空白
        assertEquals("tiny shop 42", MerchantCategoryRuleController.merchantKey("Tiny Shop 42"));
        // 只有完整單字才算連鎖品牌
        assertEquals("colesville bakery", MerchantCategoryRuleController.merchantKey("Colesville Bakery"));
        assertEquals("", MerchantCategoryRuleController.merchantKey(null));
    }

    @Test
    void savesRuleForAuthenticatedMemberOnly() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.queryForObject(anyString(), eq(Integer.class), eq(7L), anyString())).thenReturn(0);
        var controller = new MerchantCategoryRuleController(db, null);
        var saved = controller.save(member(7L),
            new HashMap<>(Map.of("merchant", "Bean Cafe", "group", "FOOD", "category", "COFFEE", "userSeq", 99)));
        assertEquals("COFFEE", saved.get("category"));
        verify(db).update(anyString(), eq(7L), eq("bean cafe"), eq("Bean Cafe"), eq("FOOD"), eq("COFFEE"));
    }

    @Test
    void rejectsInvalidCategoryOrMissingMerchant() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var controller = new MerchantCategoryRuleController(db, null);
        for (Map<String, Object> body : List.<Map<String, Object>>of(
            Map.of("merchant", "Bean Cafe", "group", "LIFE", "category", "COFFEE"),
            Map.of("merchant", "Bean Cafe", "group", "FINANCE", "category", "INVESTMENT_LOSS"),
            Map.of("merchant", " ", "group", "FOOD", "category", "COFFEE"))) {
            var error = assertThrows(ResponseStatusException.class,
                () -> controller.save(member(7L), new HashMap<>(body)), body.toString());
            assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        }
        assertThrows(ResponseStatusException.class, () -> controller.save(member(7L), null));
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void enforcesRuleLimit() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.queryForObject(anyString(), eq(Integer.class), eq(7L), anyString()))
            .thenReturn(MerchantCategoryRuleController.MAX_RULES);
        var controller = new MerchantCategoryRuleController(db, null);
        assertThrows(ResponseStatusException.class, () -> controller.save(member(7L),
            new HashMap<>(Map.of("merchant", "New Shop", "group", "FOOD", "category", "DINING"))));
    }

    @Test
    void deleteIsScopedToOwner() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        new MerchantCategoryRuleController(db, null).delete(member(7L), 3L);
        verify(db).update("DELETE FROM merchant_category_rule WHERE user_seq = ? AND seq = ?", 7L, 3L);
    }

    @SuppressWarnings("unchecked")
    @Test
    void lookupIgnoresRulesThatNoLongerMatchCategoryTable() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(anyString(), any(RowMapper.class), eq(7L), eq("bean cafe")))
            .thenReturn(List.<String[]>of(new String[] { "LIFE", "COFFEE" }));
        assertTrue(MerchantCategoryRuleController.lookup(db, 7L, "Bean Cafe").isEmpty());
        when(db.query(anyString(), any(RowMapper.class), eq(8L), eq("bean cafe")))
            .thenReturn(List.<String[]>of(new String[] { "FOOD", "COFFEE" }));
        assertArrayEquals(new String[] { "FOOD", "COFFEE" },
            MerchantCategoryRuleController.lookup(db, 8L, "Bean Cafe").orElseThrow());
    }

    @SuppressWarnings("unchecked")
    @Test
    void quickExpenseUsesMemberRuleBeforeHintAndKeyword() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(7L);
        // 這位會員把 Coles 設成「其他」：優先於 categoryHint（Groceries）與關鍵字（Coles → 採買）
        when(db.query(anyString(), any(RowMapper.class), eq(7L), eq("coles")))
            .thenReturn(List.<String[]>of(new String[] { "OTHER", "OTHER" }));
        var controller = new QuickEntryController(keys, ledger, db, null);
        controller.quickExpense("Bearer " + KEY, new HashMap<>(Map.of(
            "amount", "43.54", "merchant", "COLES 4521", "categoryHint", "Groceries")));
        ArgumentCaptor<Map<String, Object>> record = ArgumentCaptor.forClass(Map.class);
        verify(ledger).saveExpense(any(), anyString(), record.capture());
        assertEquals("OTHER", record.getValue().get("category"));
        assertEquals("MERCHANT_RULE", record.getValue().get("categorySource"));
    }

    @SuppressWarnings("unchecked")
    @Test
    void anotherMembersRuleDoesNotApply() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(8L);
        when(db.query(anyString(), any(RowMapper.class), eq(7L), eq("coles")))
            .thenReturn(List.<String[]>of(new String[] { "OTHER", "OTHER" }));
        var controller = new QuickEntryController(keys, ledger, db, null);
        controller.quickExpense("Bearer " + KEY, new HashMap<>(Map.of("amount", "43.54", "merchant", "Coles")));
        ArgumentCaptor<Map<String, Object>> record = ArgumentCaptor.forClass(Map.class);
        verify(ledger).saveExpense(any(), anyString(), record.capture());
        assertEquals("GROCERIES", record.getValue().get("category"));
        assertEquals("KEYWORD", record.getValue().get("categorySource"));
    }
}
