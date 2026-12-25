package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** 使用次數：只收名單內的代碼、合併後才寫資料庫、不存個人資料。 */
class UsageCounterTest {
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final UsageCounter usage = new UsageCounter(db);

    private static Map<String, Object> item(String event, Object detail, Object uses) {
        return Map.of("event", event, "detail", detail, "uses", uses);
    }

    @SuppressWarnings("unchecked")
    private List<Object[]> written(int calls) {
        ArgumentCaptor<List<Object[]>> rows = ArgumentCaptor.forClass(List.class);
        verify(db, times(calls)).batchUpdate(anyString(), rows.capture());
        return rows.getValue();
    }

    @Test
    void ignoresAnythingOutsideTheAllowlist() {
        assertEquals(0, usage.add(false, List.of(item("page", "someone@example.com", 1), item("secret", "x", 1),
            item("page", "ledger", 0), item("page", "ledger", "3"), item("page", 5, 1), "text")));
        usage.flush();
        verifyNoInteractions(db);
    }

    @Test
    void mergesCountsAndWritesOncePerFlush() {
        usage.add(false, List.of(item("page", "ledger", 2)));
        usage.add(false, List.of(item("page", "ledger", 3)));
        usage.add(true, List.of(item("page", "ledger", 9999)));
        verifyNoInteractions(db);
        usage.flush();
        var rows = written(1);
        assertEquals(2, rows.size());
        for (Object[] row : rows)
            assertEquals("GUEST".equals(row[1]) ? 5L : (long) UsageCounter.MAX_USES, row[4]);
        usage.flush(); // 沒有新資料就不連資料庫
        written(1);
    }

    @Test
    void keepsCountsWhenTheDatabaseIsDown() {
        usage.add(false, List.of(item("open", "web", 1)));
        doThrow(new DataAccessResourceFailureException("down")).when(db).batchUpdate(anyString(), anyList());
        usage.flush();
        reset(db);
        usage.add(false, List.of(item("open", "web", 1)));
        usage.flush();
        assertEquals(2L, written(1).getFirst()[4]);
    }

    @Test
    void limitsRequestSizeAndRate() {
        var controller = new UsageController(usage, new AutoPayThrottle());
        var request = new MockHttpServletRequest();
        assertThrows(ResponseStatusException.class, () -> controller.record(request, Map.of()));
        assertThrows(ResponseStatusException.class, () -> controller.record(request,
            Map.of("items", Collections.nCopies(UsageCounter.MAX_ITEMS + 1, item("open", "web", 1)))));
        assertThrows(ResponseStatusException.class, () -> {
            for (int i = 0; i <= UsageController.MAX_PER_MINUTE; i++) controller.record(request, Map.of("items", List.of()));
        });
    }

    @Test
    void tableHoldsNoPersonalColumns() throws Exception {
        String sql = Files.readString(Path.of("src/main/resources/db/migration/V31__usage_daily.sql"));
        String table = sql.substring(sql.indexOf("CREATE TABLE"));
        for (String column : List.of("user_seq", "email", "ip", "device", "cents")) assertTrue(!table.contains(" " + column), column);
    }

    @Test
    void frontendAndBackendListsMatch() throws Exception {
        String source = Files.readString(Path.of("../src/domain/usageEvents.js"));
        UsageCounter.ALLOWED.forEach((event, details) -> {
            assertTrue(source.contains(event + ":"), event);
            for (String detail : details) assertTrue(source.contains("'" + detail + "'"), event + "/" + detail);
        });
    }
}
