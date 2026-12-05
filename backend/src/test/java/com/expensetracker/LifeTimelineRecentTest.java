package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

/** 首頁最近生活時間軸：只讀本人、數量有上限、摘要不切壞文字。 */
class LifeTimelineRecentTest {
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final DailyJournalController controller = new DailyJournalController(db);

    private static UsernamePasswordAuthenticationToken member(long seq) {
        return new UsernamePasswordAuthenticationToken(seq, null, List.of());
    }

    @Test
    @SuppressWarnings("unchecked")
    void recentReadsOnlyTheSignedInMemberAndClampsTheLimit() {
        when(db.queryForObject(contains("COUNT(*)"), eq(Integer.class), eq(7L))).thenReturn(4);
        when(db.query(contains("ORDER BY journal_date DESC LIMIT ?"), any(RowMapper.class), eq(7L), eq(10)))
            .thenReturn(List.of(Map.of("date", "2026-12-05", "mood", "GREAT", "excerpt", "海邊")));

        var result = controller.recent(member(7), 999);

        assertEquals(4, result.get("recordDays"));
        assertEquals(1, ((List<?>) result.get("recent")).size());
        verify(db).query(contains("WHERE user_seq = ?"), any(RowMapper.class), eq(7L), eq(10));
    }

    @Test
    @SuppressWarnings("unchecked")
    void limitBelowOneBecomesOne() {
        when(db.queryForObject(contains("COUNT(*)"), eq(Integer.class), eq(3L))).thenReturn(null);
        when(db.query(contains("LIMIT ?"), any(RowMapper.class), eq(3L), eq(1))).thenReturn(List.of());

        var result = controller.recent(member(3), 0);

        assertEquals(0, result.get("recordDays"));
        verify(db).query(contains("LIMIT ?"), any(RowMapper.class), eq(3L), eq(1));
    }

    @Test
    void anonymousRequestsAreRejected() {
        assertThrows(RuntimeException.class, () -> controller.recent(null, 3));
    }

    @Test
    void excerptCollapsesWhitespaceAndKeepsEmojiIntact() {
        assertEquals("", DailyJournalController.excerpt(null));
        assertEquals("今天 去海邊", DailyJournalController.excerpt("  今天\n\n去海邊  "));
        String longText = "🌊".repeat(130);
        String excerpt = DailyJournalController.excerpt(longText);
        assertEquals(DailyJournalController.EXCERPT_LENGTH + 1, excerpt.codePointCount(0, excerpt.length()));
        assertEquals("🌊".repeat(DailyJournalController.EXCERPT_LENGTH) + "…", excerpt);
    }
}
