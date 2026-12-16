package com.expensetracker;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyFactory;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.X509EncodedKeySpec;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;

/** Compiled into a temporary directory solely for the isolated test process. */
@Configuration(proxyBeanMethods = false)
class LocalGoogleFixture {
    @Bean
    @Primary
    GoogleIdTokenService testIdentity() throws Exception {
        String client = System.getenv("GOOGLE_CLIENT_ID");
        if (!"127.0.0.1".equals(System.getenv("SERVER_ADDRESS")) || !"local-qa".equals(client)) {
            throw new IllegalStateException("The fixture needs its own loopback environment");
        }
        var key = new X509EncodedKeySpec(Files.readAllBytes(Path.of("public.der")));
        var rsa = (RSAPublicKey) KeyFactory.getInstance("RSA").generatePublic(key);
        return new GoogleIdTokenService(client, NimbusJwtDecoder.withPublicKey(rsa).build());
    }
}
