package com.expensetracker;

import static org.junit.jupiter.api.Assertions.*;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.web.server.ResponseStatusException;

class GoogleIdTokenServiceTest {
    static final String CLIENT = "unit-test-client";
    private static RSAKey key;
    private static GoogleIdTokenService verifier;

    @BeforeAll
    static void setup() throws Exception {
        key = new RSAKeyGenerator(2048).generate();
        verifier = new GoogleIdTokenService(CLIENT,
            NimbusJwtDecoder.withPublicKey(key.toRSAPublicKey()).build());
    }

    private JWTClaimsSet.Builder claims() {
        return new JWTClaimsSet.Builder()
            .issuer("https://accounts.google.com").audience(CLIENT)
            .subject("private-id").issueTime(Date.from(Instant.now().minusSeconds(10)))
            .expirationTime(Date.from(Instant.now().plusSeconds(600)))
            .claim("email", "member@example.test").claim("email_verified", true)
            .claim("name", "Test").claim("hd", "example.test");
    }

    private String signed(JWTClaimsSet.Builder claims, RSAKey signer) throws Exception {
        var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.RS256), claims.build());
        jwt.sign(new RSASSASigner(signer));
        return jwt.serialize();
    }

    private GoogleIdentity verify(JWTClaimsSet.Builder claims) throws Exception {
        return verifier.verify(signed(claims, key));
    }

    @Test
    void verifiesSignatureAndBothIssuersWithoutNetwork() throws Exception {
        var identity = verify(claims());
        assertEquals("private-id", identity.sub());
        assertEquals("member@example.test", identity.email());
        assertEquals("example.test", identity.hostedDomain());
        assertEquals("Test", identity.name());
        assertNotNull(identity.issuedAt());
        assertTrue(identity.emailVerified());
        assertFalse(identity.toString().contains("private-id"));
        assertFalse(identity.toString().contains("@"));
        assertTrue(verify(claims().issuer("accounts.google.com")
            .audience(List.of("other", CLIENT)).claim("email_verified", "true")).emailVerified());
        assertFalse(verify(claims().claim("email_verified", false)).emailVerified());
        assertFalse(verify(claims().claim("email_verified", "false")).emailVerified());
        assertFalse(verify(claims().claim("email_verified", null)).emailVerified());
    }

    @Test
    void rejectionIsUniformForEveryInvalidCredential() throws Exception {
        var now = Instant.now();
        var invalid = List.of(
            claims().issuer("https://attacker.example.test"), claims().issuer(null),
            claims().audience("another-client"), claims().audience(List.of()),
            claims().expirationTime(null), claims().issueTime(null),
            claims().issueTime(Date.from(now.minusSeconds(4000))),
            claims().issueTime(Date.from(now.plusSeconds(120))),
            claims().issueTime(Date.from(now.minusSeconds(300))).expirationTime(Date.from(now.minusSeconds(120))),
            claims().notBeforeTime(Date.from(now.plusSeconds(120))),
            claims().subject(null), claims().subject(" "), claims().subject("x".repeat(256)),
            claims().claim("email", null), claims().claim("email", "invalid"));
        for (var bad : invalid) reject(signed(bad, key));
        reject(signed(claims(), new RSAKeyGenerator(2048).generate()));
        reject("not.a.credential");
    }

    private void reject(String token) {
        var failure = assertThrows(ResponseStatusException.class, () -> verifier.verify(token));
        assertEquals(HttpStatus.UNAUTHORIZED, failure.getStatusCode());
        assertEquals("Google 登入驗證失敗，請再試一次", failure.getReason());
        assertFalse(failure.toString().contains(token));
    }

    @Test
    void checksLimitsBeforeDecodingAndStaysOffWithoutClient() {
        for (var value : List.of(" ", "", "x".repeat(4097)))
            assertEquals(HttpStatus.BAD_REQUEST,
                assertThrows(ResponseStatusException.class, () -> verifier.verify(value)).getStatusCode());
        var disabled = new GoogleIdTokenService("   ");
        assertEquals("", disabled.clientId());
        assertFalse(disabled.enabled());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> disabled.verify("unparsed")).getStatusCode());
    }
}
