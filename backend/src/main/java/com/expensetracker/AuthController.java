package com.expensetracker;

import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.Map;
import java.util.function.Function;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    private final EmailCodeService codes;
    private final MailService mail;
    private final EmailVerificationService links;
    private final EmailRateLimit rate;

    private final ThemeService themes;
    private final GoogleIdTokenService google;
    private final GoogleAuthRateLimit googleRate;

    AuthController(AuthService auth, EmailCodeService codes, MailService mail, EmailVerificationService links,
                   EmailRateLimit rate, ThemeService themes, GoogleIdTokenService google, GoogleAuthRateLimit googleRate) {
        this.google = google;
        this.googleRate = googleRate;
        this.themes = themes;
        this.auth = auth;
        this.codes = codes;
        this.mail = mail;
        this.links = links;
        this.rate = rate;
    }

    record Credentials(String email, String password) {
        @Override public String toString() { return "Credentials[redacted]"; }
    }
    record RegisterRequest(String email, String password, String code, String locale) {
        @Override public String toString() { return "RegisterRequest[redacted]"; }
    }
    record CodeRequest(String email, String purpose, String locale) {
        @Override public String toString() { return "CodeRequest[redacted]"; }
    }
    record TokenResponse(String token, Instant expiresAt, String email, java.util.List<String> roles,
                         long userSeq, boolean emailVerified, boolean emailVerificationAvailable,
                         boolean hasPassword, boolean googleLinked, boolean newAccount) {
        @Override public String toString() { return "TokenResponse[redacted]"; }
    }

    private TokenResponse response(AuthService.IssuedToken result) {
        return response(result, false);
    }

    private TokenResponse response(AuthService.IssuedToken result, boolean newAccount) {
        var member = auth.sessionProfile(result.userSeq());
        return new TokenResponse(result.token(), result.expiresAt(), member.email(), member.roles(),
            member.userSeq(), member.verified(), mail.linksEnabled(), member.hasPassword(), member.googleLinked(), newAccount);
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> safeAuthError(ResponseStatusException exception) {
        if (exception instanceof GoogleAuthError error) return ResponseEntity.status(error.getStatusCode()).body(error.body());
        return ResponseEntity.status(exception.getStatusCode())
            .body(Map.of("detail", exception.getReason() == null ? "請檢查輸入資料" : exception.getReason()));
    }

    static final int MIN_PASSWORD_LENGTH = 8;
    static final String PASSWORD_RULE = "密碼須為 8 至 128 個字元，且包含大寫字母、小寫字母、數字與特殊符號";

    /** 註冊／重設／修改密碼的規則：8–128 字元，大寫、小寫、數字、特殊符號（非英數、非空白）各至少一個。 */
    static boolean meetsPasswordPolicy(String password) {
        return password != null
            && password.length() >= MIN_PASSWORD_LENGTH && password.length() <= 128
            && password.chars().anyMatch(c -> c >= 'A' && c <= 'Z')
            && password.chars().anyMatch(c -> c >= 'a' && c <= 'z')
            && password.chars().anyMatch(c -> c >= '0' && c <= '9')
            && password.chars().anyMatch(c -> !(c >= 'A' && c <= 'Z') && !(c >= 'a' && c <= 'z')
                && !(c >= '0' && c <= '9') && !Character.isWhitespace(c));
    }

    /** 設定新密碼時（註冊、忘記密碼重設）：先做基本檢查，再套用完整密碼規則。登入不套用，舊帳號才能繼續登入。 */
    static void validateNewPassword(Credentials credentials) {
        validate(credentials);
        if (!meetsPasswordPolicy(credentials.password()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PASSWORD_RULE);
    }

    static void validate(Credentials credentials) {
        if (credentials == null || credentials.email() == null ||
            credentials.email().length() > 100 ||
            !credentials.email().trim().matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請輸入有效的 Email");
        }
        if (credentials.password() == null || credentials.password().isBlank() || credentials.password().length() < MIN_PASSWORD_LENGTH ||
            credentials.password().length() > 128) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "密碼須為 8 至 128 個字元");
        }
    }

    /** Stricter only for mail delivery and new accounts. Keep existing login behaviour. */
    static void validateAddress(String email) {
        validate(new Credentials(email, "x".repeat(MIN_PASSWORD_LENGTH)));
        String address = AuthService.normalizeEmail(email);
        try {
            var parsed = new InternetAddress(address, true);
            parsed.validate();
            if (address.length() > 100 || address.codePoints().anyMatch(Character::isISOControl)
                || !address.equals(parsed.getAddress()) || parsed.isGroup()) throw new AddressException();
        } catch (AddressException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請輸入有效的 Email");
        }
    }

    /** emailVerification is the pre-v2.2 flag for codes during registration, retained for existing clients. */
    @GetMapping("/config")
    Map<String, Object> config() {
        return Map.of("emailVerification", mail.registrationCodeRequired(),
            "emailVerificationAvailable", mail.linksEnabled(), "passwordResetAvailable", mail.enabled(),
            "themes", themes.catalog(false), "googleClientId", google.clientId());
    }

    record GoogleRequest(String idToken, String locale, Boolean confirmDifferentEmail) {
        @Override public String toString() { return "GoogleRequest[redacted]"; }
    }

    @PostMapping("/google")
    TokenResponse google(@RequestBody GoogleRequest request, HttpServletRequest source) {
        return withGoogle(request, source, null, identity -> {
            var result = auth.googleSignIn(identity);
            return response(result.token(), result.newAccount());
        });
    }

    @PostMapping("/google/link")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void linkGoogle(Authentication authentication, @RequestBody GoogleRequest request, HttpServletRequest source) {
        Long owner = (Long) authentication.getPrincipal();
        withGoogle(request, source, owner, identity -> {
            auth.linkGoogle(owner, identity, Boolean.TRUE.equals(request.confirmDifferentEmail()));
            return null;
        });
    }

    private <T> T withGoogle(GoogleRequest request, HttpServletRequest source, Long owner,
                             Function<GoogleIdentity, T> operation) {
        if (!google.enabled()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Google 登入尚未啟用");
        try {
            googleRate.check(source.getRemoteAddr());
            GoogleIdentity identity = google.verify(request.idToken());
            // The controller is intentionally not transactional. The first service call must
            // roll back completely before we re-read a concurrent winner in a NEW transaction.
            try {
                return operation.apply(identity);
            } catch (DuplicateKeyException conflict) {
                try {
                    return operation.apply(identity);
                } catch (DuplicateKeyException repeated) {
                    throw new GoogleAuthError(HttpStatus.CONFLICT, "GOOGLE_ALREADY_LINKED",
                        "這個 Google 帳號已綁定另一個帳號");
                }
            }
        } catch (ResponseStatusException failure) {
            String code = failure instanceof GoogleAuthError error ? error.code() : "INVALID_TOKEN";
            if (!"GOOGLE_EMAIL_CONFIRMATION_REQUIRED".equals(code)) auth.googleFailed(owner, code);
            throw failure;
        }
    }

    @PostMapping("/email-code")
    ResponseEntity<Map<String, Object>> emailCode(@RequestBody CodeRequest request, HttpServletRequest source) {
        if (request == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請輸入有效的 Email");
        validateAddress(request.email());
        EmailCodeService.Purpose purpose;
        try {
            purpose = EmailCodeService.Purpose.valueOf(String.valueOf(request.purpose()));
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "不支援的驗證類型");
        }
        rate.send(source.getRemoteAddr());
        codes.request(AuthService.normalizeEmail(request.email()), purpose, request.locale());
        return ResponseEntity.accepted().body(Map.of(
            "resendAfterSeconds", EmailCodeService.RESEND_SECONDS,
            "expiresInMinutes", EmailCodeService.CODE_TTL_MINUTES));
    }

    @PostMapping("/register")
    @Transactional(noRollbackFor = EmailCodeService.CodeRefused.class)
    TokenResponse register(@RequestBody RegisterRequest request, HttpServletRequest source) {
        if (request == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請輸入有效的 Email");
        validateNewPassword(new Credentials(request.email(), request.password()));
        validateAddress(request.email());
        boolean codeRequired = mail.registrationCodeRequired();
        if (codeRequired) {
            rate.check(source.getRemoteAddr());
            codes.verify(AuthService.normalizeEmail(request.email()), EmailCodeService.Purpose.REGISTER, request.code());
        } else {
            rate.send(source.getRemoteAddr());
        }
        var result = auth.register(request.email(), request.password(), codeRequired);
        if (codeRequired) mail.notifyAfterCommit(result.email(), MailTemplate.welcome(request.locale()));
        else if (mail.linksEnabled()) links.request(result.userSeq(), null, null, request.locale());
        return response(result);
    }

    @PostMapping("/reset-password")
    @Transactional(noRollbackFor = EmailCodeService.CodeRefused.class)
    TokenResponse resetPassword(@RequestBody RegisterRequest request, HttpServletRequest source) {
        if (request == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請輸入有效的 Email");
        if (!mail.enabled()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email 驗證尚未啟用");
        validateNewPassword(new Credentials(request.email(), request.password()));
        rate.check(source.getRemoteAddr());
        codes.verify(AuthService.normalizeEmail(request.email()), EmailCodeService.Purpose.RESET_PASSWORD, request.code());
        var result = auth.resetPassword(request.email(), request.password());
        mail.notifyAfterCommit(result.email(), MailTemplate.passwordReset(request.locale()));
        return response(result);
    }

    @PostMapping("/login")
    TokenResponse login(@RequestBody Credentials credentials, HttpServletRequest request) {
        validate(credentials);
        var result = auth.login(credentials.email(), credentials.password(), request.getRemoteAddr());
        return response(result);
    }

    @PostMapping("/logout")
    @org.springframework.web.bind.annotation.ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(Authentication authentication, @RequestHeader("Authorization") String header) {
        auth.logout((Long) authentication.getPrincipal(), header.substring(7));
    }

    @GetMapping("/me")
    Map<String, Object> me(Authentication authentication) {
        var member = auth.sessionProfile((Long) authentication.getPrincipal());
        return Map.of("email", member.email(), "roles", member.roles(), "userSeq", member.userSeq(),
            "emailVerified", member.verified(), "emailVerificationAvailable", mail.linksEnabled(),
            "hasPassword", member.hasPassword(), "googleLinked", member.googleLinked());
    }
}
