package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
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

import java.nio.file.Files;
import java.nio.file.Path;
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
import tools.jackson.databind.ObjectMapper;

/** 每週生活費預算：整數 cents 上下界、停用為 null、匯入模式只在未設定時寫入。 */
class WeeklyBudgetTest {
    private static final long USER = 7L;
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final FinanceController controller = new FinanceController(db, new ObjectMapper());
    private final UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(USER, null, List.of());

    @SuppressWarnings("unchecked")
    private void storedBudget(Object value) {
        when(db.query(eq("SELECT weekly_budget_cents FROM user_preferences WHERE user_seq=?"), any(RowMapper.class),
            eq(USER))).thenReturn(java.util.Collections.singletonList(value));
    }

    private static Map<String, Object> body(Object cents, String mode) {
        Map<String, Object> body = new HashMap<>();
        body.put("weeklyBudgetCents", cents);
        if (mode != null) body.put("mode", mode);
        return body;
    }

    @Test
    void validatesRange() {
        assertEquals(30_000L, FinanceController.weeklyBudget(30_000));
        assertEquals(100_000L, FinanceController.weeklyBudget(100_000));
        assertNull(FinanceController.weeklyBudget(null));
        for (Object invalid : new Object[] { 0, -1, 100_001, "12.5", "abc" }) {
            var error = assertThrows(ResponseStatusException.class, () -> FinanceController.weeklyBudget(invalid),
                String.valueOf(invalid));
            assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        }
    }

    @Test
    void savesAndReturnsStoredValue() {
        storedBudget(30_000L);
        var result = controller.saveWeeklyBudget(auth, body(30_000, null));
        assertEquals(30_000L, result.get("weeklyBudgetCents"));
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(db).update(sql.capture(), eq(USER), eq(30_000L));
        assertTrue(!sql.getValue().contains("IS NULL"), "一般儲存應直接覆寫");
    }

    @Test
    void clearingStoresNull() {
        storedBudget(null);
        var result = controller.saveWeeklyBudget(auth, body(null, null));
        assertNull(result.get("weeklyBudgetCents"));
        verify(db).update(anyString(), eq(USER), eq((Object) null));
    }

    @Test
    void importModeOnlyWritesWhenEmptyAndReturnsExistingValue() {
        // 會員在另一台裝置已設定 A$250：匯入 A$300 不覆寫，回傳實際保存的 A$250
        storedBudget(25_000L);
        var result = controller.saveWeeklyBudget(auth, body(30_000, "IF_EMPTY"));
        assertEquals(25_000L, result.get("weeklyBudgetCents"));
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(db).update(sql.capture(), eq(USER), eq(30_000L));
        assertTrue(sql.getValue().contains("WHERE user_preferences.weekly_budget_cents IS NULL"));
    }

    @Test
    void importModeRequiresAmount() {
        assertThrows(ResponseStatusException.class, () -> controller.saveWeeklyBudget(auth, body(null, "IF_EMPTY")));
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void migrationAddsNullableColumnOnly() throws Exception {
        String sql = Files.readAllLines(Path.of("src/main/resources/db/migration/V20__weekly_budget.sql")).stream()
            .filter(line -> !line.startsWith("--")).reduce("", (a, b) -> a + b + "\n");
        assertTrue(sql.contains("ALTER TABLE user_preferences ADD COLUMN weekly_budget_cents BIGINT"));
        assertTrue(!sql.contains("NOT NULL") && !sql.contains("DROP") && !sql.contains("DEFAULT"));
    }
}
