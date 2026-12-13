package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;

/** Apple Pay 設定 V2：一次性配對碼、金鑰交換、確認與狀態查詢。 */
class QuickEntryPairingTest {
    private static final String CODE = "etp_" + "A".repeat(16) + "b".repeat(16);
    private static final String NEW_KEY = "qe_" + "N".repeat(16) + "k".repeat(16);

    private static UsernamePasswordAuthenticationToken member(long seq) {
        return new UsernamePasswordAuthenticationToken(seq, null, List.of());
    }

    private static QuickEntryPairingController controller(JdbcTemplate db) {
        when(db.queryForObject(contains("email_verified_at IS NOT NULL"), eq(Boolean.class),
                org.mockito.ArgumentMatchers.anyLong())).thenReturn(true);
        return new QuickEntryPairingController(db, new QuickEntryService(db), null);
    }

    @Test
    void pairStoresOnlyHashAndExpiresInFiveMinutes() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var result = controller(db).pair(member(7L));
        String code = (String) result.get("pairingCode");
        assertTrue(QuickEntryPairingController.CODE.matcher(code).matches(), code);
        long seconds = Instant.parse((String) result.get("expiresAt")).getEpochSecond() - Instant.now().getEpochSecond();
        assertTrue(seconds > 290 && seconds <= 300, "expires in " + seconds);
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(db).update(contains("INSERT INTO quick_entry_pairing"), args.capture());
        List<Object> values = Arrays.asList(args.getValue());
        assertTrue(values.contains(QuickEntryService.hash(code)));
        assertFalse(values.contains(code), "配對碼原文不能存進資料庫");
        assertEquals(7L, values.get(1));
        // 產生配對碼不停用現有記帳金鑰；只讓同一會員舊的配對碼失效
        verify(db, never()).update(contains("UPDATE quick_entry_token"), any(Object[].class));
        verify(db).update(contains("SET expires_at = now()"), eq(7L));
    }

    @Test
    void pairIsRateLimitedPerMember() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var pairing = controller(db);
        for (int i = 0; i < QuickEntryPairingController.PAIR_PER_10_MINUTES; i++) pairing.pair(member(7L));
        var error = assertThrows(ResponseStatusException.class, () -> pairing.pair(member(7L)));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, error.getStatusCode());
        pairing.pair(member(8L)); // 其他會員不受影響
    }

    @Test
    void activateRejectsMalformedCodeWithoutTouchingDatabase() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var pairing = controller(db);
        for (Map<String, Object> body : List.<Map<String, Object>>of(Map.of(), Map.of("pairingCode", "etp_short"),
            Map.of("pairingCode", NEW_KEY))) {
            var error = assertThrows(ResponseStatusException.class,
                () -> pairing.activate(new HashMap<>(body), new MockHttpServletRequest()));
            assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        }
        verify(db, never()).query(anyString(), any(RowMapper.class), any(Object[].class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void activateConsumesCodeAtomicallyAndReturnsOnlyQuickEntryKey() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(contains("RETURNING p.user_seq"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(7L));
        var result = controller(db).activate(new HashMap<>(Map.of("pairingCode", CODE, "shortcutVersion", "2.0.0")),
            new MockHttpServletRequest());
        String token = (String) result.get("token");
        assertTrue(QuickEntryService.TOKEN.matcher(token).matches());
        assertEquals("/quick-entry/confirm", result.get("confirmPath"));
        assertFalse(result.containsKey("sessionToken") || result.containsKey("jwt") || result.containsKey("authToken"));
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(db).query(contains("consumed_at IS NULL AND p.expires_at > now()"), any(RowMapper.class), args.capture());
        List<Object> values = Arrays.asList(args.getValue());
        assertEquals("2.0.0", values.get(0));
        assertEquals(QuickEntryService.hash(token), values.get(1), "待啟用金鑰只存雜湊");
        assertEquals(QuickEntryService.hash(CODE), values.get(3));
        assertFalse(values.contains(CODE) || values.contains(token));
        // 交換時還不寫入 quick_entry_token：舊金鑰在確認前繼續有效
        verify(db, never()).update(contains("quick_entry_token"), any(Object[].class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void activateFailsForExpiredUsedOrUnknownCode() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(contains("RETURNING p.user_seq"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        var error = assertThrows(ResponseStatusException.class,
            () -> controller(db).activate(new HashMap<>(Map.of("pairingCode", CODE)), new MockHttpServletRequest()));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        assertFalse(error.getReason().contains(CODE), "錯誤訊息不能包含配對碼");
    }

    @Test
    void activateIsRateLimitedPerAddress() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        var pairing = controller(db);
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("203.0.113.9");
        for (int i = 0; i < QuickEntryPairingController.ACTIVATE_PER_MINUTE; i++)
            assertThrows(ResponseStatusException.class, () -> pairing.activate(new HashMap<>(), request));
        var error = assertThrows(ResponseStatusException.class, () -> pairing.activate(new HashMap<>(), request));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, error.getStatusCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void confirmActivatesNewKeyAndOnlyThenRevokesOldOne() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(contains("pending_token_hash = ?"), any(RowMapper.class), eq(QuickEntryService.hash(NEW_KEY)),
            eq(QuickEntryPairingController.CONFIRM_MINUTES)))
            .thenReturn(List.<Object>of((Object) new Object[] { "pair-1", 7L, "qe_NNNN" }));
        when(db.queryForObject(contains("INSERT INTO quick_entry_token"), eq(Long.class), eq(7L),
            eq(QuickEntryService.hash(NEW_KEY)), eq("qe_NNNN"))).thenReturn(42L);
        var result = controller(db).confirm("Bearer " + NEW_KEY);
        assertEquals(true, result.get("ok"));
        var order = inOrder(db);
        order.verify(db).update(contains("UPDATE quick_entry_token SET revoked_at"), eq(7L));
        order.verify(db).queryForObject(contains("INSERT INTO quick_entry_token"), eq(Long.class), eq(7L),
            eq(QuickEntryService.hash(NEW_KEY)), eq("qe_NNNN"));
        order.verify(db).update(contains("confirmed_at = now()"), eq(42L), eq("pair-1"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void confirmWithUnknownOrRevokedKeyFailsAndKeepsExistingKey() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        var error = assertThrows(ResponseStatusException.class, () -> controller(db).confirm("Bearer " + NEW_KEY));
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
        verify(db, never()).update(contains("revoked_at = now()"), any(Object[].class));
        assertThrows(ResponseStatusException.class, () -> controller(db).confirm("Bearer " + CODE));
        assertThrows(ResponseStatusException.class, () -> controller(db).confirm(null));
    }

    @Test
    @SuppressWarnings("unchecked")
    void confirmRetryWithAlreadyActiveKeySucceedsWithoutChanges() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(contains("pending_token_hash = ?"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        when(db.query(contains("t.token_hash = ?"), any(RowMapper.class), eq(QuickEntryService.hash(NEW_KEY))))
            .thenReturn(List.<Object>of(7L));
        assertEquals(true, controller(db).confirm("Bearer " + NEW_KEY).get("ok"));
        verify(db, never()).update(contains("revoked_at = now()"), any(Object[].class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void statusIsScopedToOwnerAndNeverReturnsSecrets() {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(contains("FROM quick_entry_pairing WHERE id = ? AND user_seq = ?"), any(RowMapper.class),
            eq(QuickEntryPairingController.CONFIRM_MINUTES), eq("pair-1"), eq(8L))).thenReturn(List.of());
        var error = assertThrows(ResponseStatusException.class, () -> controller(db).status(member(8L), "pair-1"));
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        assertThrows(ResponseStatusException.class, () -> controller(db).status(member(8L), " "));

        Map<String, Object> linked = new HashMap<>(Map.of("state", "LINKED", "expiresAt", "2026-12-06T00:05:00Z"));
        when(db.query(contains("FROM quick_entry_pairing WHERE id = ? AND user_seq = ?"), any(RowMapper.class),
            eq(QuickEntryPairingController.CONFIRM_MINUTES), eq("pair-1"), eq(7L))).thenReturn(List.of(linked));
        var result = controller(db).status(member(7L), "pair-1");
        assertEquals("LINKED", result.get("state"));
        assertFalse(result.containsKey("pairingCode") || result.containsKey("token"));
    }

    // ---- 設定狀態（帳號頁與支出頁卡片依此顯示） ----

    @SuppressWarnings("unchecked")
    private static JdbcTemplate statusDb(Map<String, Object> token, Timestamp lastEntry, int openPairings, int everTokens) {
        JdbcTemplate db = mock(JdbcTemplate.class);
        when(db.query(contains("FROM quick_entry_token t"), any(RowMapper.class), eq(7L)))
            .thenReturn(token == null ? List.of() : new ArrayList<>(List.of(new HashMap<>(token))));
        List<Object> last = new ArrayList<>();
        last.add(lastEntry);
        when(db.query(contains("FROM expense_record"), any(RowMapper.class), eq(7L))).thenReturn(last);
        when(db.queryForObject(contains("FROM quick_entry_pairing"), eq(Integer.class), eq(7L))).thenReturn(openPairings);
        when(db.queryForObject(contains("SELECT count(*) FROM quick_entry_token"), eq(Integer.class), eq(7L)))
            .thenReturn(everTokens);
        return db;
    }

    private static Map<String, Object> token(String createdAt, String confirmedAt) {
        Map<String, Object> map = new HashMap<>(Map.of("active", true, "prefix", "qe_AAAA", "createdAt", createdAt));
        map.put("confirmedAt", confirmedAt);
        map.put("lastUsedAt", "2026-12-06T09:00:00Z");
        return map;
    }

    @Test
    void setupStateFollowsBackendFactsNotLastUsedAt() {
        String created = "2026-12-06T01:00:00Z";
        assertEquals("NOT_CONFIGURED", new QuickEntryService(statusDb(null, null, 0, 0)).status(7L).get("setupState"));
        assertEquals("PAIRING", new QuickEntryService(statusDb(null, null, 1, 0)).status(7L).get("setupState"));
        assertEquals("REVOKED", new QuickEntryService(statusDb(null, null, 0, 2)).status(7L).get("setupState"));
        // 有金鑰、有 lastUsedAt，但沒經過配對確認 → 只是 LINKED，不算完成
        assertEquals("LINKED", new QuickEntryService(statusDb(token(created, null), null, 0, 1)).status(7L).get("setupState"));
        // 配對確認了、還沒有消費 → 等待第一筆
        assertEquals("WAITING_FOR_TRANSACTION",
            new QuickEntryService(statusDb(token(created, "2026-12-06T01:01:00Z"), null, 0, 1)).status(7L).get("setupState"));
        // 只有舊金鑰時代的消費 → 不算這次設定已驗證
        Timestamp before = Timestamp.from(Instant.parse("2026-12-05T01:00:00Z"));
        assertEquals("WAITING_FOR_TRANSACTION",
            new QuickEntryService(statusDb(token(created, "2026-12-06T01:01:00Z"), before, 0, 1)).status(7L).get("setupState"));
        Timestamp after = Timestamp.from(Instant.parse("2026-12-06T02:00:00Z"));
        var verified = new QuickEntryService(statusDb(token(created, "2026-12-06T01:01:00Z"), after, 0, 1)).status(7L);
        assertEquals("VERIFIED", verified.get("setupState"));
        assertNotEquals(null, verified.get("lastEntryAt"));
        assertFalse(verified.containsKey("token"));
    }

    @Test
    void secretsAreLongRandomAndDistinct() {
        String a = QuickEntryService.newSecret(QuickEntryPairingController.CODE_PREFIX);
        String b = QuickEntryService.newSecret(QuickEntryPairingController.CODE_PREFIX);
        assertNotEquals(a, b);
        assertEquals(36, a.length());
        assertTrue(argThatMatches(a));
    }

    private static boolean argThatMatches(String code) {
        return QuickEntryPairingController.CODE.matcher(code).matches();
    }
}
