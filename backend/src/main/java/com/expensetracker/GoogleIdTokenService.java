package com.expensetracker;

import java.time.Instant;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** GIS is only a proof of identity. It never becomes an application session. */
@Service
class GoogleIdTokenService {
    private static final String CERTS = "https://www.googleapis.com/oauth2/v3/certs";
    private static final int MAX_TOKEN_LENGTH = 4096;
    private static final int CLOCK_SKEW_SECONDS = 60;
    private final String clientId;
    private final OAuth2TokenValidator<Jwt> validator;
    private JwtDecoder decoder;

    @Autowired
    GoogleIdTokenService(@Value("${app.google.client-id:}") String clientId) {
        this(clientId, null);
    }

    GoogleIdTokenService(String clientId, JwtDecoder decoder) {
        this.clientId = clientId == null ? "" : clientId.strip();
        this.decoder = decoder;
        this.validator = new DelegatingOAuth2TokenValidator<>(new JwtTimestampValidator(), this::validateClaims);
    }

    boolean enabled() { return !clientId.isEmpty(); }
    String clientId() { return clientId; }

    // The lazy Nimbus decoder pins RS256, caches keys and refreshes on key rotation.
    private synchronized JwtDecoder decoder() {
        if (decoder == null) decoder = NimbusJwtDecoder.withJwkSetUri(CERTS).build();
        return decoder;
    }

    private OAuth2TokenValidatorResult validateClaims(Jwt jwt) {
        String issuer = jwt.getClaimAsString("iss");
        Instant issued = jwt.getIssuedAt();
        Instant expires = jwt.getExpiresAt();
        Instant now = Instant.now();
        if (("https://accounts.google.com".equals(issuer) || "accounts.google.com".equals(issuer))
                && jwt.getAudience() != null && jwt.getAudience().contains(clientId)
                && issued != null && expires != null && issued.isBefore(expires)
                && !issued.isAfter(now.plusSeconds(CLOCK_SKEW_SECONDS))
                && !issued.isBefore(now.minusSeconds(3600 + CLOCK_SKEW_SECONDS))) {
            return OAuth2TokenValidatorResult.success();
        }
        return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token"));
    }

    GoogleIdentity verify(String idToken) {
        if (!enabled()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Google 登入尚未啟用");
        if (idToken == null || idToken.length() > MAX_TOKEN_LENGTH || idToken.isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "請重新使用 Google 確認身分");
        try {
            Jwt jwt = decoder().decode(idToken);
            if (validator.validate(jwt).hasErrors()) throw invalid();
            var claims = jwt.getClaims();
            if (!(claims.get("sub") instanceof String sub) || sub.isBlank() || sub.length() > 255
                    || sub.codePoints().anyMatch(Character::isISOControl)
                    || !(claims.get("email") instanceof String email)) throw invalid();
            AuthController.validateAddress(email);
            Object verified = claims.get("email_verified");
            return new GoogleIdentity(sub, email, Boolean.TRUE.equals(verified) || "true".equals(verified),
                claims.get("hd") instanceof String domain ? domain : null,
                claims.get("name") instanceof String name ? name : null, jwt.getIssuedAt());
        } catch (RuntimeException failure) {
            // A decoder exception may contain claims. Never forward its message, cause or token.
            throw invalid();
        }
    }

    private static GoogleAuthError invalid() {
        return new GoogleAuthError(HttpStatus.UNAUTHORIZED, "GOOGLE_INVALID_TOKEN", "Google 登入驗證失敗，請再試一次");
    }
}

record GoogleIdentity(String sub, String email, boolean emailVerified, String hostedDomain,
                      String name, Instant issuedAt) {
    boolean authoritative() {
        return AuthService.normalizeEmail(email).endsWith("@gmail.com")
            || (hostedDomain != null && !hostedDomain.isBlank());
    }
    @Override public String toString() { return "GoogleIdentity[redacted]"; }
}
