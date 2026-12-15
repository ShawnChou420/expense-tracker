package com.expensetracker;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

@SuppressWarnings("unchecked")
class GoogleLoginTest {
    private static final String ADDRESS = "a.b+test@gmail.com";
    private static final String SUBJECT = "google-test-subject";
    private static final GoogleIdentity ID = new GoogleIdentity(SUBJECT, "A.B+test@gmail.com", true, null,
        "  Nick  ", Instant.now());
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final ActivityLog activity = mock(ActivityLog.class);
    private final GoogleIdTokenService verifier = mock(GoogleIdTokenService.class);
    private final AuthService service = new AuthService(db, encoder, activity, verifier);

    private void found(String field, Object value, String address, boolean verified, String sub, String status) {
        when(db.query(contains("WHERE " + field + " = ? FOR UPDATE"), any(RowMapper.class), eq(value)))
            .thenReturn(List.of(new GoogleAccountStore.Member(7L, address, verified, sub, status)));
    }

    private void email(boolean verified, String sub) {
        found("email_normalized", ADDRESS, ADDRESS, verified, sub, "ACTIVE");
    }

    private void allowUpdate() {
        when(db.update(contains("SET google_sub = ?"), eq(SUBJECT), anyString(), eq(7L))).thenReturn(1);
    }

    private void noLinkOrLogin() {
        verify(db, never()).update(anyString(), any(Object[].class));
        verify(db, never()).queryForObject(contains("INSERT INTO user_info"), eq(Long.class), any(Object[].class));
    }

    @Test
    void knownSubjectUsesOriginalAccountEvenAfterGoogleChangesEmail() {
        found("google_sub", SUBJECT, "old@example.test", true, SUBJECT, "ACTIVE");
        var result = service.googleSignIn(ID);
        assertFalse(result.newAccount());
        assertEquals(7L, result.token().userSeq());
        assertEquals("old@example.test", result.token().email());
        assertEquals(43, result.token().token().length());
        verify(db).update(startsWith("INSERT INTO auth_session"), eq(AuthService.hash(result.token().token())), eq(7L), any());
        verify(db, never()).update(contains("revoked_at"), any(Object[].class));
        verify(activity).record(7L, "USER", "GOOGLE_LOGIN", true, null, null);
    }

    @Test
    void disabledSubjectCannotSignIn() {
        found("google_sub", SUBJECT, ADDRESS, true, SUBJECT, "DISABLED");
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> service.googleSignIn(ID)).getStatusCode());
        noLinkOrLogin();
    }

    @Test
    void disabledEmailAndDisabledOwnerCannotLink() {
        found("email_normalized", ADDRESS, ADDRESS, true, null, "DISABLED");
        found("seq", 7L, ADDRESS, true, null, "DISABLED");
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> service.googleSignIn(ID)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> service.linkGoogle(7L, ID)).getStatusCode());
        noLinkOrLogin();
    }

    @Test
    void createsPasswordlessAccountAndSanitizesName() {
        when(db.queryForObject(contains("INSERT INTO user_info"), eq(Long.class), anyString(),
            eq(ADDRESS), eq(ADDRESS), eq(SUBJECT), eq("Nick"))).thenReturn(17L);
        var result = service.googleSignIn(ID);
        assertTrue(result.newAccount());
        assertEquals(17L, result.token().userSeq());
        verify(db).query(contains("pg_advisory_xact_lock(hashtextextended(?, 30))"), any(RowMapper.class), eq(ADDRESS));
        verify(db).queryForObject(contains("NULL, ?, 'GOOGLE', now()"), eq(Long.class),
            anyString(), eq(ADDRESS), eq(ADDRESS), eq(SUBJECT), eq("Nick"));
        verify(activity).record(17L, "USER", "GOOGLE_REGISTER", true, null, null);
        assertNull(GoogleAccountStore.nickname("x".repeat(51)));
        assertNull(GoogleAccountStore.nickname("aa\nb"));
        assertNull(GoogleAccountStore.nickname("  "));
    }

    @Test
    void verifiedGmailAutomaticallyLinksWithAConditionalUpdate() {
        email(true, null);
        allowUpdate();
        assertFalse(service.googleSignIn(ID).newAccount());
        verify(db).update(contains("google_sub IS NULL AND account_status = 'ACTIVE'"), eq(SUBJECT), eq(ADDRESS), eq(7L));
        verify(activity).record(7L, "USER", "GOOGLE_LINK", true, null, null);
    }

    @Test
    void workspaceAuthoritativeButUnhostedExternalAddressRequiresPassword() {
        var address = "member@example.test";
        found("email_normalized", address, address, true, null, "ACTIVE");
        var external = new GoogleIdentity(SUBJECT, address, true, null, null, Instant.now());
        assertEquals("ACCOUNT_EXISTS_LOGIN_REQUIRED",
            assertThrows(GoogleAuthError.class, () -> service.googleSignIn(external)).code());
        noLinkOrLogin();
        allowUpdate();
        assertFalse(service.googleSignIn(new GoogleIdentity(SUBJECT, address, true,
            "example.test", null, Instant.now())).newAccount());
    }

    @Test
    void neverAdoptsAnUnverifiedLocalAccount() {
        email(false, null);
        var error = assertThrows(GoogleAuthError.class, () -> service.googleSignIn(ID));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        assertEquals("ACCOUNT_EXISTS_LOGIN_REQUIRED", error.code());
        noLinkOrLogin();
    }

    @Test
    void neverOverwritesTheOtherSubject() {
        email(true, "other");
        assertEquals("GOOGLE_ACCOUNT_MISMATCH",
            assertThrows(GoogleAuthError.class, () -> service.googleSignIn(ID)).code());
        noLinkOrLogin();
    }

    @Test
    void legacyAndUnverifiedAddressesCannotCreateAnAccount() {
        when(db.queryForObject(contains("email_normalized IS NULL"), eq(Boolean.class), eq(ADDRESS), eq(0L)))
            .thenReturn(true);
        assertEquals(HttpStatus.CONFLICT,
            assertThrows(ResponseStatusException.class, () -> service.googleSignIn(ID)).getStatusCode());
        var unverified = new GoogleIdentity(SUBJECT, ADDRESS, false, null, null, Instant.now());
        assertEquals(HttpStatus.BAD_REQUEST,
            assertThrows(ResponseStatusException.class, () -> service.googleSignIn(unverified)).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST,
            assertThrows(ResponseStatusException.class, () -> service.linkGoogle(7L, unverified)).getStatusCode());
        noLinkOrLogin();
    }

    @Test
    void manualLinkCannotTakeAnotherMembersSubjectOrOverwriteOwnLink() {
        found("seq", 7L, ADDRESS, false, "previous", "ACTIVE");
        assertEquals(HttpStatus.CONFLICT,
            assertThrows(ResponseStatusException.class, () -> service.linkGoogle(7L, ID)).getStatusCode());
        found("seq", 7L, ADDRESS, false, null, "ACTIVE");
        when(db.queryForObject(contains("EXISTS(SELECT 1 FROM user_info WHERE google_sub = ?"),
            eq(Boolean.class), eq(SUBJECT))).thenReturn(true);
        assertEquals("GOOGLE_ALREADY_LINKED", assertThrows(GoogleAuthError.class,
            () -> service.linkGoogle(7L, ID)).code());
        noLinkOrLogin();
    }

    @Test
    void matchingEmailVerifiesWithoutChangingAddressAndLostRaceNeverIssuesSession() {
        found("seq", 7L, ADDRESS, false, null, "ACTIVE");
        allowUpdate();
        service.linkGoogle(7L, ID);
        verify(db).update(contains("COALESCE(email_verified_at, now())"), eq(SUBJECT), eq(ADDRESS), eq(7L));
        verify(db, never()).update(contains("SET email_normalized"), any(Object[].class));
        verify(db, never()).update(contains("INSERT INTO auth_session"), any(Object[].class));
        when(db.update(contains("SET google_sub = ?"), eq(SUBJECT), anyString(), eq(7L))).thenReturn(0);
        email(true, null);
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
            () -> service.googleSignIn(ID)).getStatusCode());
        verify(db, never()).update(contains("INSERT INTO auth_session"), any(Object[].class));
    }

    @Test
    void differentEmailNeedsSeparateConsentAndKeepsOriginalVerification() {
        found("seq", 7L, "other@example.test", false, null, "ACTIVE");
        var confirmation = assertThrows(GoogleAuthError.class, () -> service.linkGoogle(7L, ID));
        assertEquals("GOOGLE_EMAIL_CONFIRMATION_REQUIRED", confirmation.code());
        assertFalse(confirmation.body().toString().contains(ADDRESS));
        noLinkOrLogin();
        allowUpdate();
        service.linkGoogle(7L, ID, true);
        verify(db).update(contains("ELSE email_verified_at END"), eq(SUBJECT), eq(ADDRESS), eq(7L));
    }

    @Test
    void passwordlessLoginRunsDummyHashAndDoesNotExposeAccount() {
        when(db.query(startsWith("SELECT seq, password_hash"), any(RowMapper.class), eq(ADDRESS)))
            .thenReturn(java.util.Collections.singletonList(new Object[]{7L, null, "ACTIVE"}));
        when(encoder.encode(anyString())).thenReturn("dummy");
        for (int i = 0; i < 5; i++) {
            var error = assertThrows(ResponseStatusException.class, () -> service.login(ADDRESS, "test", "ip"));
            assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
            assertEquals("Email 或密碼不正確", error.getReason());
        }
        verify(encoder, times(5)).matches("test", "dummy");
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, assertThrows(ResponseStatusException.class,
            () -> service.login(ADDRESS, "test", "ip")).getStatusCode());
        noLinkOrLogin();
    }

    @Test
    void googleEmailChangeExplainsRestrictionEvenWhenMailIsOff() {
        var auth = mock(AuthService.class);
        var links = new EmailVerificationService(db, mock(MailService.class), auth);
        when(auth.accountFor(7L)).thenReturn(new AuthService.AccountInfo(ADDRESS, null, null, false, true));
        var error = assertThrows(ResponseStatusException.class,
            () -> links.request(7L, "new@example.test", null, "zh-TW"));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        assertEquals("此帳號使用 Google 登入，暫不支援更改 Email", error.getReason());
        when(auth.accountFor(7L)).thenReturn(new AuthService.AccountInfo(ADDRESS, null, null));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, assertThrows(ResponseStatusException.class,
            () -> links.request(7L, "new@example.test", null, "zh-TW")).getStatusCode());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, assertThrows(ResponseStatusException.class,
            () -> links.request(7L, null, null, "zh-TW")).getStatusCode());
        verifyNoInteractions(db);
    }

    @Test
    void googleOnlyChangesReturnHelpfulErrors() {
        var password = assertThrows(ResponseStatusException.class,
            () -> service.changePassword(7L, "session", "test", "new"));
        var email = assertThrows(ResponseStatusException.class, () -> service.reauthenticateEmail(7L, "test"));
        for (var err : List.of(password, email)) {
            assertEquals(HttpStatus.BAD_REQUEST, err.getStatusCode());
            assertTrue(err.getReason().contains("Google"));
        }
        noLinkOrLogin();
    }

    @Test
    void deletionMethodComesFromAccountEvenIfBodyChoosesAnotherMethod() {
        var auth = mock(AuthService.class);
        var account = new AccountController(auth);
        var member = mock(Authentication.class);
        when(member.getPrincipal()).thenReturn(7L);
        when(auth.accountFor(7L)).thenReturn(new AuthService.AccountInfo(ADDRESS, null, null, true, true));
        var request = new AccountController.DeleteAccountRequest(null, "fresh");
        var error = assertThrows(ResponseStatusException.class,
            () -> account.deleteAccount(member, "Bearer session", request));
        assertEquals("請輸入密碼", error.getReason());
        verify(auth, never()).deleteGoogleAccount(anyLong(), anyString(), anyString());
        account.deleteAccount(member, "Bearer session", new AccountController.DeleteAccountRequest("pw", "ignored"));
        verify(auth).deleteAccount(7L, "pw");
        when(auth.accountFor(7L)).thenReturn(new AuthService.AccountInfo(ADDRESS, null, null, false, true));
        account.deleteAccount(member, "Bearer session", new AccountController.DeleteAccountRequest(null, null));
        verify(auth).deleteGoogleAccount(7L, "session", null);
        account.deleteAccount(member, "Bearer session", new AccountController.DeleteAccountRequest("ignored", "fresh"));
        verify(auth).deleteGoogleAccount(7L, "session", "fresh");
    }

    @Test
    void deleteRequiresAnIndependentFreshGoogleCredentialAndSameSubject() {
        when(verifier.verify("fresh")).thenReturn(ID);
        when(db.queryForObject(contains("u.password_hash IS NULL"), eq(Boolean.class), eq(7L), eq(SUBJECT),
            eq(AuthService.hash("session")), any())).thenReturn(true);
        service.deleteGoogleAccount(7L, "session", "fresh");
        var order = inOrder(db);
        for (String sql : AuthService.ACCOUNT_DELETE_STATEMENTS) order.verify(db).update(sql, 7L);
    }

    @Test
    void wrongSubjectOldFutureOrMissingCredentialNeverDeleteAndCountTowardsLimit() {
        for (int seconds : new int[] {-310, 200}) {
            var stale = new GoogleIdentity(SUBJECT, ADDRESS, true, null, null, Instant.now().plusSeconds(seconds));
            when(verifier.verify(Integer.toString(seconds))).thenReturn(stale);
        }
        when(verifier.verify("wrong")).thenReturn(ID);
        when(verifier.verify("missing")).thenReturn(new GoogleIdentity(SUBJECT, ADDRESS, true, null, null, null));
        when(verifier.verify("")).thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST));
        for (var token : List.of("", "wrong", "missing", "-310", "200"))
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.deleteGoogleAccount(7L, "session", token)).getStatusCode());
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, assertThrows(ResponseStatusException.class,
            () -> service.deleteGoogleAccount(7L, "session", "wrong")).getStatusCode());
        noLinkOrLogin();
    }

    @Test
    void endpointsAreOffByDefaultAndDoNotDisturbExistingConfig() {
        var themes = mock(ThemeService.class);
        when(themes.catalog(false)).thenReturn(new ThemeService.Catalog(1L, "classic", List.of()));
        when(verifier.clientId()).thenReturn("");
        var controller = controller(service, themes);
        var req = new AuthController.GoogleRequest("secret", "ja", false);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> controller.google(req, new MockHttpServletRequest())).getStatusCode());
        var config = controller.config();
        assertEquals("", config.get("googleClientId"));
        assertTrue(config.keySet().containsAll(List.of("themes", "emailVerification", "emailVerificationAvailable",
            "passwordResetAvailable")));
        assertFalse(req.toString().contains("secret"));
        assertFalse(new AccountController.DeleteAccountRequest(null,"secret").toString().contains("secret"));
    }

    @Test
    void browserRequestsDeserializeWithoutOptionalConfirmation() {
        var mapper = new tools.jackson.databind.ObjectMapper();
        var login = mapper.readValue("""
            {"idToken":"proof","locale":"zh-TW"}
            """, AuthController.GoogleRequest.class);
        assertEquals("proof", login.idToken());
        assertFalse(Boolean.TRUE.equals(login.confirmDifferentEmail()));
        var link = mapper.readValue("""
            {"idToken":"proof"}
            """, AuthController.GoogleRequest.class);
        assertFalse(Boolean.TRUE.equals(link.confirmDifferentEmail()));
        var confirmation = mapper.readValue("""
            {"idToken":"proof","confirmDifferentEmail":true}
            """, AuthController.GoogleRequest.class);
        assertTrue(confirmation.confirmDifferentEmail());
        var deletion = mapper.readValue("""
            {"googleIdToken":"fresh"}
            """, AccountController.DeleteAccountRequest.class);
        assertEquals("fresh", deletion.googleIdToken());
        assertNull(deletion.password());
    }

    private AuthController controller(AuthService auth, ThemeService themes) {
        return new AuthController(auth, mock(EmailCodeService.class), mock(MailService.class),
            mock(EmailVerificationService.class), new EmailRateLimit(), themes, verifier, new GoogleAuthRateLimit());
    }

    @Test
    void retryAfterUniqueCollisionReentersTransactionalServiceAndReturnsExistingSession() {
        var auth = mock(AuthService.class);
        var controller = controller(auth, mock(ThemeService.class));
        when(verifier.enabled()).thenReturn(true);
        when(verifier.verify("proof")).thenReturn(ID);
        var issued = new AuthService.IssuedToken("test-session", Instant.now(), ADDRESS, 7L);
        when(auth.googleSignIn(ID)).thenThrow(new DuplicateKeyException("collision"))
            .thenReturn(new AuthService.GoogleResult(issued, false))
            .thenReturn(new AuthService.GoogleResult(issued, true));
        when(auth.sessionProfile(7L)).thenReturn(new AuthService.SessionProfile(7L, ADDRESS, true, List.of(), false, true));
        var req = new AuthController.GoogleRequest("proof", "ja", false);
        var existing = controller.google(req, new MockHttpServletRequest());
        assertFalse(existing.newAccount());
        assertEquals(7L, existing.userSeq());
        assertFalse(existing.hasPassword());
        assertTrue(existing.googleLinked());
        verify(auth, times(2)).googleSignIn(ID);
        assertTrue(controller.google(req, new MockHttpServletRequest()).newAccount());
        var member = mock(Authentication.class);
        when(member.getPrincipal()).thenReturn(7L);
        assertEquals(true, controller.me(member).get("googleLinked"));
        assertEquals(false, controller.me(member).get("hasPassword"));
    }

    @Test
    void sharedRateLimitErrorCodesAndAuthenticatedLinkOwner() {
        var auth = mock(AuthService.class);
        var controller = controller(auth, mock(ThemeService.class));
        var req = new AuthController.GoogleRequest("proof", "ko", false);
        var source = new MockHttpServletRequest();
        var member = mock(Authentication.class);
        when(member.getPrincipal()).thenReturn(17L);
        when(verifier.enabled()).thenReturn(true);
        when(verifier.verify("proof")).thenReturn(ID);
        when(auth.googleSignIn(ID)).thenThrow(new GoogleAuthError(HttpStatus.CONFLICT,
            "ACCOUNT_EXISTS_LOGIN_REQUIRED", "detail"));
        for (int i = 0; i < 30; i++) {
            var err = assertThrows(ResponseStatusException.class, () -> controller.google(req, source));
            var response = controller.safeAuthError(err);
            assertEquals(HttpStatus.CONFLICT, response.getStatusCode());
            assertEquals("ACCOUNT_EXISTS_LOGIN_REQUIRED", response.getBody().get("code"));
            controller.linkGoogle(member, req, source);
        }
        verify(auth, times(30)).linkGoogle(17L, ID, false);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, assertThrows(ResponseStatusException.class,
            () -> controller.linkGoogle(member, req, source)).getStatusCode());
        source.setRemoteAddr("192.0.2.1");
        controller.linkGoogle(member, req, source);
        verify(auth).googleFailed(17L, "RATE_LIMITED");
    }

    @Test
    void googleEndpointIsPublicButLinkRequiresAnAuthenticatedOwner() throws Exception {
        var file = Files.readString(Path.of("src/main/java/com/expensetracker/SecurityConfig.java"));
        var login = file.substring(file.indexOf("\"/api/auth/login\""));
        assertTrue(login.substring(0, login.indexOf(".permitAll()")).contains("\"/api/auth/google\""));
        assertFalse(file.contains("\"/api/auth/google/link\""));
        assertFalse(file.contains("\"/api/auth/google/**\""));
        assertTrue(file.contains(".anyRequest().authenticated()"));
    }
}
