package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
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
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

/** Apple Pay 自動記帳：金鑰只能新增支出、金額與商家解析、重送不重複。 */
class QuickEntryTest {
    private static final String KEY = "qe_" + "A".repeat(16) + "b".repeat(16);

    @Test
    void parsesCommonAmountFormats() {
        assertEquals(1250, QuickEntryService.parseAmountCents("$12.50"));
        assertEquals(123_400, QuickEntryService.parseAmountCents("A$1,234.00"));
        assertEquals(900, QuickEntryService.parseAmountCents("AU$ 9"));
        assertEquals(1250, QuickEntryService.parseAmountCents("12.50 AUD"));
        assertEquals(1250, QuickEntryService.parseAmountCents(12.5));
        assertEquals(1251, QuickEntryService.parseAmountCents("12.505"));
    }

    @Test
    void rejectsInvalidAmounts() {
        for (Object value : new Object[] { "-3", "0", "$0.00", "abc", "", null, "100000.00" }) {
            var error = assertThrows(ResponseStatusException.class, () -> QuickEntryService.parseAmountCents(value),
                String.valueOf(value));
            assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        }
    }

    @Test
    void flagsForeignCurrency() {
        assertTrue(QuickEntryService.looksForeign("US$12.00"));
        assertTrue(QuickEntryService.looksForeign("€5.00"));
        assertTrue(QuickEntryService.looksForeign("1200 JPY"));
        assertFalse(QuickEntryService.looksForeign("$12.00"));
        assertFalse(QuickEntryService.looksForeign("A$12.00"));
    }

    @Test
    void categorizesByMerchant() {
        assertArrayEquals(new String[] { "FOOD", "GROCERIES" }, QuickEntryService.categorize("WOOLWORTHS 1234 GRIFFITH"));
        assertArrayEquals(new String[] { "FOOD", "GROCERIES" }, QuickEntryService.categorize("Coles"));
        assertArrayEquals(new String[] { "TRANSPORT", "FUEL" }, QuickEntryService.categorize("BP Griffith"));
        assertArrayEquals(new String[] { "TRANSPORT", "FUEL" }, QuickEntryService.categorize("Ampol Foodary"));
        assertArrayEquals(new String[] { "FOOD", "DINING" }, QuickEntryService.categorize("McDonald's Griffith"));
        assertArrayEquals(new String[] { "FOOD", "COFFEE" }, QuickEntryService.categorize("Bean Cafe"));
        assertArrayEquals(new String[] { "OTHER", "OTHER" }, QuickEntryService.categorize("BPM Studio"));
        assertArrayEquals(new String[] { "OTHER", "OTHER" }, QuickEntryService.categorize(null));
    }

    @Test
    void issuesRandomKeyAndStoresOnlyHash() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var service = new QuickEntryService(db);
        var issued = service.issue(7L);
        assertTrue(issued.token().matches("qe_[A-Za-z0-9]{32}"));
        assertEquals(issued.token().substring(0, 7), issued.prefix());
        verify(db).update(eq("UPDATE quick_entry_token SET revoked_at = now() WHERE user_seq = ? AND revoked_at IS NULL"), eq(7L));
        verify(db).update(eq("INSERT INTO quick_entry_token(user_seq, token_hash, token_prefix) VALUES (?, ?, ?)"),
            eq(7L), eq(QuickEntryService.hash(issued.token())), eq(issued.prefix()));
        assertFalse(issued.token().equals(service.issue(7L).token()));
    }

    @Test
    void rejectsMalformedOrUnknownKeysWithoutTouchingLedger() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var service = new QuickEntryService(db);
        for (String header : new String[] { null, "", "Bearer ", "Bearer abc", "Basic " + KEY, "Bearer " + KEY + "x" }) {
            var error = assertThrows(ResponseStatusException.class, () -> service.userFor(header), String.valueOf(header));
            assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
        }
        when(db.query(anyString(), any(RowMapper.class), anyString())).thenReturn(List.of());
        var error = assertThrows(ResponseStatusException.class, () -> service.userFor("Bearer " + KEY));
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
    }

    @Test
    void acceptsActiveKeyAndThrottles() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var service = new QuickEntryService(db);
        when(db.query(anyString(), any(RowMapper.class), eq(QuickEntryService.hash(KEY)))).thenReturn(List.of(7L));
        for (int i = 0; i < QuickEntryService.RATE_PER_MINUTE; i++) assertEquals(7L, service.userFor("Bearer " + KEY));
        var error = assertThrows(ResponseStatusException.class, () -> service.userFor("Bearer " + KEY));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, error.getStatusCode());
    }

    @Test
    void quickKeyIsNeverALoginSession() {
        // TokenFilter 只認 40–100 字的登入 token；快速記帳金鑰（35 字）不會被當成登入，打其他 API 一律 401
        var auth = new AuthService(mock(JdbcTemplate.class), null);
        assertNull(auth.findUserForToken(KEY));
    }

    @SuppressWarnings("unchecked")
    @Test
    void createsPendingExpenseThroughLedger() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(7L);
        when(db.query(anyString(), any(RowMapper.class), eq(7L), eq(1250L), eq("WOOLWORTHS GRIFFITH"), any()))
            .thenReturn(List.of());
        var controller = new QuickEntryController(keys, ledger, db, null);
        Map<String, Object> body = new HashMap<>(Map.of("amount", "$12.50", "merchant", " WOOLWORTHS  GRIFFITH ",
            "card", "CommBank Debit", "date", "2026-12-02"));

        var result = controller.quickExpense("Bearer " + KEY, body);

        ArgumentCaptor<Authentication> owner = ArgumentCaptor.forClass(Authentication.class);
        ArgumentCaptor<String> id = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Map<String, Object>> record = ArgumentCaptor.forClass(Map.class);
        verify(ledger).saveExpense(owner.capture(), id.capture(), record.capture());
        assertEquals(7L, owner.getValue().getPrincipal());
        assertTrue(id.getValue().matches("applepay-[a-f0-9]{20}"));
        var saved = record.getValue();
        assertEquals(id.getValue(), saved.get("id"));
        assertEquals(1250L, saved.get("amountCents"));
        assertEquals("2026-12-02", saved.get("date"));
        assertEquals("FOOD", saved.get("group"));
        assertEquals("GROCERIES", saved.get("category"));
        assertEquals("PAID", saved.get("status"));
        assertEquals("NONE", saved.get("frequency"));
        assertEquals(true, saved.get("needsReview"));
        assertEquals("APPLE_PAY", saved.get("source"));
        assertEquals("WOOLWORTHS GRIFFITH", saved.get("title"));
        assertEquals("Apple Pay · CommBank Debit", saved.get("note"));
        assertEquals("已記帳 $12.50 WOOLWORTHS GRIFFITH", result.get("message"));
        assertEquals(false, result.get("duplicate"));
    }

    @SuppressWarnings("unchecked")
    @Test
    void resendWithinTwoMinutesIsNotDuplicated() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(7L);
        when(db.query(anyString(), any(RowMapper.class), eq(7L), eq(500L), eq("Coles"), any()))
            .thenReturn(List.of("applepay-existing"));
        var controller = new QuickEntryController(keys, ledger, db, null);

        var result = controller.quickExpense("Bearer " + KEY, new HashMap<>(Map.of("amount", "5", "merchant", "Coles")));

        assertEquals(true, result.get("duplicate"));
        assertEquals("applepay-existing", result.get("id"));
        verify(ledger, never()).saveExpense(any(), anyString(), any());
    }

    @Test
    void invalidKeyStopsBeforeReadingBody() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        when(keys.userFor(any())).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        var controller = new QuickEntryController(keys, ledger, mock(JdbcTemplate.class), null);
        assertThrows(ResponseStatusException.class, () -> controller.quickExpense("Bearer nope", Map.of("amount", "5")));
        verify(ledger, never()).saveExpense(any(), anyString(), any());
    }

    @Test
    void foreignAmountIsNotedForReview() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor(any())).thenReturn(7L);
        var controller = new QuickEntryController(keys, ledger, db, null);
        controller.quickExpense("Bearer " + KEY, new HashMap<>(Map.of("amount", "US$10.00", "merchant", "Amazon US")));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> record = ArgumentCaptor.forClass(Map.class);
        verify(ledger).saveExpense(any(), anyString(), record.capture());
        assertTrue(String.valueOf(record.getValue().get("note")).startsWith("可能是外幣"));
    }
    @SuppressWarnings("unchecked")
    @Test
    void pingConfirmsKeyWithoutCreatingAnything() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(7L);
        when(db.query(anyString(), any(RowMapper.class), eq(7L))).thenReturn(List.of("Shawn"));
        var controller = new QuickEntryController(keys, ledger, db, null);

        var result = controller.ping("Bearer " + KEY);

        assertEquals(true, result.get("ok"));
        assertTrue(String.valueOf(result.get("message")).startsWith("已連結 Shawn"));
        verify(ledger, never()).saveExpense(any(), anyString(), any());
    }

    @Test
    void pingRejectsInvalidKey() {
        QuickEntryService keys = mock(QuickEntryService.class);
        when(keys.userFor(any())).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        var controller = new QuickEntryController(keys, mock(LedgerController.class), mock(JdbcTemplate.class), null);
        var error = assertThrows(ResponseStatusException.class, () -> controller.ping("Bearer nope"));
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
    }
}
