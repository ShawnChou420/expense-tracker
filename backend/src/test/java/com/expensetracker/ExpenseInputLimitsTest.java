package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * 收據 OCR v1.1 §8：前端（含 OCR 帶入）的支出欄位一律不可信任，後端獨立檢查金額範圍與文字長度。
 * 資料歸屬一律取自驗證身分，不看 body 裡的 user_seq。
 */
class ExpenseInputLimitsTest {
    private static final long USER = 7L;

    @SuppressWarnings("unchecked")
    private static JdbcTemplate db() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.queryForObject(anyString(), any(RowMapper.class), any(Object[].class)))
            .thenReturn(new Object[] { 1L, true });
        when(db.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        return db;
    }

    private static Map<String, Object> expense(Object amountCents) {
        Map<String, Object> body = new HashMap<>();
        body.put("id", "exp-1");
        body.put("date", "2026-12-05");
        body.put("amountCents", amountCents);
        body.put("category", "GROCERIES");
        body.put("group", "FOOD");
        body.put("status", "PAID");
        body.put("frequency", "NONE");
        body.put("title", "Coles");
        return body;
    }

    private static HttpStatus statusOf(JdbcTemplate db, Map<String, Object> body) {
        var controller = new LedgerController(db, new ObjectMapper());
        var error = assertThrows(ResponseStatusException.class, () -> controller.saveExpense(
            new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1", body));
        return HttpStatus.valueOf(error.getStatusCode().value());
    }

    @Test
    void acceptsNormalReceiptExpense() {
        var controller = new LedgerController(db(), new ObjectMapper());
        assertDoesNotThrow(() -> controller.saveExpense(
            new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1", expense(1350)));
        assertDoesNotThrow(() -> controller.saveExpense(
            new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1",
            expense(LedgerController.MAX_EXPENSE_CENTS)));
    }

    @Test
    void rejectsInvalidOrOutOfRangeAmountsBeforeWriting() {
        for (Object amount : List.of(LedgerController.MAX_EXPENSE_CENTS + 1, "NaN", "Infinity", 12.5, -100, 0, "1e30")) {
            JdbcTemplate db = db();
            assertEquals(HttpStatus.BAD_REQUEST, statusOf(db, expense(amount)), String.valueOf(amount));
            verify(db, never()).queryForObject(anyString(), any(RowMapper.class), any(Object[].class));
        }
    }

    @Test
    void rejectsOverlongOrNonTextFields() {
        Map<String, Object> longTitle = expense(100);
        longTitle.put("title", "x".repeat(201));
        assertEquals(HttpStatus.BAD_REQUEST, statusOf(db(), longTitle));

        Map<String, Object> longNote = expense(100);
        longNote.put("note", "x".repeat(1001));
        assertEquals(HttpStatus.BAD_REQUEST, statusOf(db(), longNote));

        Map<String, Object> objectMerchant = expense(100);
        objectMerchant.put("merchant", Map.of("$ne", ""));
        assertEquals(HttpStatus.BAD_REQUEST, statusOf(db(), objectMerchant));
    }

    @Test
    void paymentMethodIsOptionalAndApplePayIsStoredAsCard() {
        Map<String, Object> blank = new HashMap<>();
        assertNull(LedgerController.paymentMethodOf(blank));

        Map<String, Object> applePay = new HashMap<>();
        applePay.put("paymentMethod", "APPLE_PAY");
        assertEquals("CARD", LedgerController.paymentMethodOf(applePay));
        assertEquals("CARD", applePay.get("paymentMethod"));

        Map<String, Object> cash = expense(100);
        cash.put("paymentMethod", "CASH");
        var controller = new LedgerController(db(), new ObjectMapper());
        assertDoesNotThrow(() -> controller.saveExpense(
            new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1", cash));

        Map<String, Object> invalid = expense(100);
        invalid.put("paymentMethod", "BITCOIN");
        assertEquals(HttpStatus.BAD_REQUEST, statusOf(db(), invalid));
    }

    @Test
    void formulaAndMarkupTextIsStoredAsPlainText() {
        Map<String, Object> body = expense(100);
        body.put("title", "=HYPERLINK(\"http://example.com\")");
        body.put("note", "<script>alert(1)</script>'; DROP TABLE expense_record;--");
        var controller = new LedgerController(db(), new ObjectMapper());
        assertDoesNotThrow(() -> controller.saveExpense(
            new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1", body));
    }
}
