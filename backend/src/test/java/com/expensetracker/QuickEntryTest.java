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
        assertArrayEquals(new String[] { "LIFE", "TRAVEL" }, QuickEntryService.categorize("SPIRIT OF TASMANIA"));
        assertArrayEquals(new String[] { "LIFE", "TRAVEL" }, QuickEntryService.categorize("QANTAS AIRWAYS"));
        assertArrayEquals(new String[] { "LIFE", "TRAVEL" }, QuickEntryService.categorize("Jetstar Airways"));
        assertArrayEquals(new String[] { "LIFE", "TRAVEL" }, QuickEntryService.categorize("VIRGIN AUSTRALIA"));
        assertArrayEquals(new String[] { "OTHER", "OTHER" }, QuickEntryService.categorize("Virgin Active"));
        assertArrayEquals(new String[] { "OTHER", "OTHER" }, QuickEntryService.categorize("BPM Studio"));
        assertArrayEquals(new String[] { "OTHER", "OTHER" }, QuickEntryService.categorize(null));
    }

    @Test
    void issuesRandomKeyAndStoresOnlyHash() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var service = new QuickEntryService(db);
        when(db.queryForObject(org.mockito.ArgumentMatchers.contains("email_verified_at IS NOT NULL"),
            eq(Boolean.class), eq(7L))).thenReturn(true);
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
    void createsPaidExpenseWithoutReviewThroughLedger() {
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
        assertEquals(false, saved.get("needsReview"));
        assertEquals("APPLE_PAY", saved.get("source"));
        assertEquals("CARD", saved.get("paymentMethod"));
        assertEquals("KEYWORD", saved.get("categorySource"));
        assertEquals("WOOLWORTHS GRIFFITH", saved.get("title"));
        assertEquals("", saved.get("note"));
        assertFalse(saved.containsKey("card"));
        assertEquals("已記帳，請開啟 Expense Tracker 查看", result.get("message"));
        assertEquals(false, result.get("duplicate"));
    }

    @SuppressWarnings("unchecked")
    @Test
    void resendWithinTwoMinutesIsNotDuplicated() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(7L);
        when(db.query(anyString(), any(RowMapper.class), eq(7L), eq(500L), eq(QuickEntryController.DUPLICATE_WINDOW_SECONDS)))
            .thenReturn(List.<String[]>of(new String[] { "applepay-existing", "COLES 1234", "" }));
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
    void foreignAmountIsRejectedInsteadOfBookedAsAud() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        when(keys.userFor(any())).thenReturn(7L);
        var controller = new QuickEntryController(keys, ledger, mock(JdbcTemplate.class), null);
        for (Map<String, Object> body : List.<Map<String, Object>>of(
            Map.of("amount", "US$10.00", "merchant", "Amazon US"),
            Map.of("amount", "10.00", "currency", "usd", "merchant", "Amazon US"),
            Map.of("amount", "1200 日圓", "merchant", "Lawson"))) {
            var error = assertThrows(ResponseStatusException.class,
                () -> controller.quickExpense("Bearer " + KEY, new HashMap<>(body)), body.toString());
            assertEquals(422, error.getStatusCode().value());
        }
        verify(ledger, never()).saveExpense(any(), anyString(), any());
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
        assertEquals("已連結 Expense Tracker", result.get("message"));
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

    // ---- 交易文字解析（rawText） ----

    private static final String COMMBANK =
        "$43.54 spent at Coles (Griffith Plaza). So far this month you've spent $47.74 on Groceries.";

    @Test
    void parsesCommBankNotificationIgnoringMonthlyTotal() {
        var parsed = QuickExpenseParser.parse(COMMBANK).orElseThrow();
        assertEquals(4354, parsed.amountCents());
        assertEquals("Coles", parsed.merchant());
        assertEquals("Griffith Plaza", parsed.merchantLocation());
        assertEquals("Groceries", parsed.categoryHint());

        var curly = QuickExpenseParser.parse("A$1,204.50 spent at JB Hi-Fi. So far this month you’ve spent $1,300.00 on Shopping.")
            .orElseThrow();
        assertEquals(120_450, curly.amountCents());
        assertEquals("JB Hi-Fi", curly.merchant());
        assertEquals("", curly.merchantLocation());

        var shortForm = QuickExpenseParser.parse("$5 spent at Bean Cafe.").orElseThrow();
        assertEquals(500, shortForm.amountCents());
        assertEquals("", shortForm.categoryHint());
    }

    @Test
    void parsesWalletThreeLineFormat() {
        var parsed = QuickExpenseParser.parse("Commonwealth Bank of Australia\nColes, Griffith, NSW\n$43.54").orElseThrow();
        assertEquals(4354, parsed.amountCents());
        assertEquals("Coles", parsed.merchant());
        assertEquals("Griffith, NSW", parsed.merchantLocation());
    }

    @Test
    void unsupportedTextIsNeverGuessed() {
        for (String text : new String[] {
            "", "hello", "Paid $12.00 and $3.00 tip", "US$43.54 spent at Amazon.",
            "€10.00 spent at Lidl.", "$0.00 spent at Coles.", "$43.54 spent at .",
            "So far this month you've spent $47.74 on Groceries.", "Bank\n$10.00\n$20.00" }) {
            assertTrue(QuickExpenseParser.parse(text).isEmpty(), text);
        }
    }

    @Test
    void mapsOnlyValidCategoryHints() {
        assertArrayEquals(new String[] { "FOOD", "GROCERIES" }, QuickExpenseParser.mapCategoryHint("Groceries").orElseThrow());
        assertArrayEquals(new String[] { "TRANSPORT", "FUEL" }, QuickExpenseParser.mapCategoryHint("FUEL").orElseThrow());
        assertTrue(QuickExpenseParser.mapCategoryHint("INVESTMENT_LOSS").isEmpty());
        assertTrue(QuickExpenseParser.mapCategoryHint("Something else").isEmpty());
        assertTrue(QuickExpenseParser.mapCategoryHint(null).isEmpty());
    }

    @Test
    void acceptsChineseAudAmountAndRejectsChineseForeignNames() {
        assertEquals(1250, QuickEntryService.parseAmountCents("12.50 澳元"));
        assertEquals(1250, QuickEntryService.parseAmountCents("A$12.50"));
        assertTrue(QuickEntryService.looksForeign("12.50 美元"));
        assertFalse(QuickEntryService.looksForeign("12.50 澳幣"));
    }

    private record Setup(QuickEntryController controller, LedgerController ledger, JdbcTemplate db) {}

    private static Setup setup() {
        QuickEntryService keys = mock(QuickEntryService.class);
        LedgerController ledger = mock(LedgerController.class);
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(keys.userFor("Bearer " + KEY)).thenReturn(7L);
        return new Setup(new QuickEntryController(keys, ledger, db, null), ledger, db);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> savedRecord(LedgerController ledger) {
        ArgumentCaptor<Map<String, Object>> record = ArgumentCaptor.forClass(Map.class);
        verify(ledger).saveExpense(any(), anyString(), record.capture());
        return record.getValue();
    }

    @Test
    void rawTextAloneCreatesCategorizedExpenseWithoutStoringTheText() {
        var s = setup();
        var result = s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("rawText", COMMBANK, "date", "2026-12-05")));
        var saved = savedRecord(s.ledger());
        assertEquals(4354L, saved.get("amountCents"));
        assertEquals("Coles", saved.get("merchant"));
        assertFalse(saved.containsKey("merchantLocation"));
        assertEquals("FOOD", saved.get("group"));
        assertEquals("GROCERIES", saved.get("category"));
        assertEquals("HINT", saved.get("categorySource"));
        assertEquals(false, saved.get("needsReview"));
        assertFalse(saved.containsKey("rawText"));
        assertFalse(saved.values().stream().anyMatch(value -> String.valueOf(value).contains("So far this month")));
        assertEquals("已記帳，請開啟 Expense Tracker 查看", result.get("message"));
    }

    @Test
    void notificationTextFieldIsAcceptedAsRawText() {
        // 舊版文字輸入，不代表能讀取銀行通知
        var s = setup();
        var result = s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of("text",
            "$3.20 spent at Cantaloupe Systems (Netcard). So far this month you've spent $54.44 on Groceries.")));
        var saved = savedRecord(s.ledger());
        assertEquals(320L, saved.get("amountCents"));
        assertEquals("Cantaloupe Systems", saved.get("merchant"));
        assertFalse(saved.containsKey("merchantLocation"));
        assertFalse(saved.containsKey("text"));
        assertEquals("已記帳，請開啟 Expense Tracker 查看", result.get("message"));
    }

    @Test
    void rawTextTakesPriorityOverText() {
        var s = setup();
        s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("rawText", COMMBANK, "text", "You paid something")));
        assertEquals(4354L, savedRecord(s.ledger()).get("amountCents"));
    }

    @Test
    void unsupportedRawTextWithoutAmountIsRejected() {
        var s = setup();
        var error = assertThrows(ResponseStatusException.class,
            () -> s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of("rawText", "You paid something"))));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        verify(s.ledger(), never()).saveExpense(any(), anyString(), any());
    }

    @Test
    void conflictingAmountAndTextIsRejected() {
        var s = setup();
        var error = assertThrows(ResponseStatusException.class, () -> s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("amount", "47.74", "rawText", COMMBANK))));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(s.ledger(), never()).saveExpense(any(), anyString(), any());
    }

    @Test
    void structuredFieldsWinWhenTheyAgreeWithText() {
        var s = setup();
        s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of(
            "amount", "43.54", "merchant", "COLES 4521", "rawText", COMMBANK)));
        var saved = savedRecord(s.ledger());
        assertEquals("COLES 4521", saved.get("merchant"));
        assertEquals(4354L, saved.get("amountCents"));
    }

    @Test
    void transactionAtSetsSydneyDate() {
        var s = setup();
        s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of(
            "amount", "9.90", "merchant", "Shell", "transactionAt", "2026-12-04T23:30:00Z")));
        var saved = savedRecord(s.ledger());
        assertEquals("2026-12-05", saved.get("date"));
        assertEquals("2026-12-04T23:30Z", saved.get("transactionAt"));
        assertThrows(ResponseStatusException.class, () -> QuickEntryController.parseTransactionAt("yesterday"));
    }

    @Test
    void unknownMerchantFallsBackToOtherWithoutReview() {
        var s = setup();
        s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of("amount", "20", "merchant", "Tiny Shop")));
        var saved = savedRecord(s.ledger());
        assertEquals("OTHER", saved.get("category"));
        assertEquals("DEFAULT", saved.get("categorySource"));
        assertEquals(false, saved.get("needsReview"));
    }

    @SuppressWarnings("unchecked")
    @Test
    void sameTransactionIdResendReturnsExistingRecord() {
        var s = setup();
        String id = "applepay-" + QuickEntryService.hash("tx-1").substring(0, 20);
        when(s.db().query(anyString(), any(RowMapper.class), eq(7L), eq(id)))
            .thenReturn(List.<Object[]>of(new Object[] { 4354L, "Coles" }));
        var result = s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("amount", "43.54", "merchant", "Coles", "transactionId", "tx-1")));
        assertEquals(true, result.get("duplicate"));
        assertEquals(id, result.get("id"));
        verify(s.ledger(), never()).saveExpense(any(), anyString(), any());
        // 先取得交易鎖再查重複，確保同時重送也只會新增一筆
        var order = org.mockito.Mockito.inOrder(s.db());
        order.verify(s.db()).queryForList(eq("SELECT pg_advisory_xact_lock(?)"), eq(QuickEntryController.lockKey(7L, "tx-1")));
        order.verify(s.db()).query(anyString(), any(RowMapper.class), eq(7L), eq(id));
    }

    @SuppressWarnings("unchecked")
    @Test
    void sameTransactionIdWithDifferentContentIsConflict() {
        var s = setup();
        String id = "applepay-" + QuickEntryService.hash("tx-1").substring(0, 20);
        when(s.db().query(anyString(), any(RowMapper.class), eq(7L), eq(id)))
            .thenReturn(List.<Object[]>of(new Object[] { 4354L, "Coles" }));
        var error = assertThrows(ResponseStatusException.class, () -> s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("amount", "50.00", "merchant", "Coles", "transactionId", "tx-1"))));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(s.ledger(), never()).saveExpense(any(), anyString(), any());
    }

    @SuppressWarnings("unchecked")
    @Test
    void differentTransactionIdsWithSameAmountAndMerchantAreBothRecorded() {
        var s = setup();
        when(s.db().query(anyString(), any(RowMapper.class), eq(7L), anyString())).thenReturn(List.of());
        s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("amount", "4.50", "merchant", "Bean Cafe", "transactionId", "tx-a")));
        s.controller().quickExpense("Bearer " + KEY,
            new HashMap<>(Map.of("amount", "4.50", "merchant", "Bean Cafe", "transactionId", "tx-b")));
        ArgumentCaptor<String> ids = ArgumentCaptor.forClass(String.class);
        verify(s.ledger(), org.mockito.Mockito.times(2)).saveExpense(any(), ids.capture(), any());
        assertEquals("applepay-" + QuickEntryService.hash("tx-a").substring(0, 20), ids.getAllValues().get(0));
        assertEquals("applepay-" + QuickEntryService.hash("tx-b").substring(0, 20), ids.getAllValues().get(1));
    }

    @SuppressWarnings("unchecked")
    @Test
    void differentShortcutIdsWithinTheWindowReuseTheAutoLoggedExpense() {
        var s = setup();
        when(s.db().query(anyString(), any(RowMapper.class), eq(7L), eq(450L), eq(QuickEntryController.DUPLICATE_WINDOW_SECONDS)))
            .thenReturn(List.<String[]>of(new String[] { "autopay-existing", "spirit of tasmania", "Spirit of Tasmania" }));
        var result = s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of(
            "amount", "4.50", "merchant", "SPIRIT OF TASMANIA", "transactionId", "legacy-tx")));
        assertEquals(true, result.get("duplicate"));
        assertEquals("autopay-existing", result.get("id"));
        verify(s.ledger(), never()).saveExpense(any(), anyString(), any());
    }

    @Test
    void idempotencyKeyMatchesTheSameRecordAsTransactionId() {
        var s = setup();
        String id = "applepay-" + QuickEntryService.hash("same-key").substring(0, 20);
        when(s.db().query(anyString(), any(RowMapper.class), eq(7L), eq(id)))
            .thenReturn(List.<Object[]>of(new Object[] { 450L, "Qantas" }));
        var result = s.controller().quickExpense("Bearer " + KEY, new HashMap<>(Map.of(
            "amount", "4.50", "merchant", "Qantas", "idempotencyKey", "same-key")));
        assertEquals(true, result.get("duplicate"));
        assertEquals(id, result.get("id"));
    }
}
