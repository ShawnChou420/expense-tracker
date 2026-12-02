package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import tools.jackson.databind.ObjectMapper;

/**
 * 修改已付款支出的金額時，付款明細（expense_payment.amount_cents）要跟著更新，
 * 否則帳本與週預算仍會讀到舊金額（例：A$42 改成 A$45）。
 * 週期帳單的歷史付款金額則不可被整批改寫。
 */
class ExpensePaymentAmountTest {
    private static final long USER = 7L;
    private static final long EXPENSE_SEQ = 99L;

    @SuppressWarnings("unchecked")
    private JdbcTemplate db(List<LocalDate> storedOccurrences) {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.queryForObject(anyString(), any(RowMapper.class), any(Object[].class)))
            .thenReturn(new Object[] { EXPENSE_SEQ, false });
        when(db.query(eq("SELECT occurrence_date FROM expense_payment WHERE user_seq=? AND expense_seq=?"),
            any(RowMapper.class), any(Object[].class))).thenReturn(storedOccurrences);
        return db;
    }

    private static Map<String, Object> expense(long amountCents, String frequency, List<String> paidDates) {
        Map<String, Object> body = new HashMap<>();
        body.put("id", "exp-1");
        body.put("date", "2026-12-01");
        body.put("amountCents", amountCents);
        body.put("category", "GROCERIES");
        body.put("group", "FOOD");
        body.put("status", "PAID");
        body.put("frequency", frequency);
        if (paidDates != null) body.put("paidDates", paidDates);
        return body;
    }

    private static List<String> amountUpdates(JdbcTemplate db) {
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(db, atLeastOnce()).update(sql.capture(), any(Object[].class));
        return sql.getAllValues().stream()
            .filter(statement -> statement.contains("UPDATE expense_payment") && statement.contains("amount_cents"))
            .toList();
    }

    @Test
    void singlePaidExpenseUpdatesStoredPaymentAmount() {
        JdbcTemplate db = db(List.of(LocalDate.parse("2026-12-01")));
        var controller = new LedgerController(db, new ObjectMapper());
        controller.saveExpense(new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1",
            expense(4500, "NONE", null));

        List<String> updates = amountUpdates(db);
        assertEquals(1, updates.size());
        verify(db).update(eq(updates.get(0)), eq(4500L), eq(USER), eq(EXPENSE_SEQ),
            eq(LocalDate.parse("2026-12-01")));
    }

    @Test
    void recurringBillKeepsHistoricalPaymentAmounts() {
        JdbcTemplate db = db(List.of(LocalDate.parse("2026-11-01"), LocalDate.parse("2026-12-01")));
        var controller = new LedgerController(db, new ObjectMapper());
        controller.saveExpense(new UsernamePasswordAuthenticationToken(USER, null, List.of()), "exp-1",
            expense(9900, "MONTHLY", List.of("2026-11-01", "2026-12-01")));

        assertTrue(amountUpdates(db).isEmpty(), "週期帳單改金額不應改寫已付款的歷史金額");
    }
}
