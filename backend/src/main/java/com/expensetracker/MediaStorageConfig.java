package com.expensetracker;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import software.amazon.awssdk.http.SdkHttpMethod;
import software.amazon.awssdk.http.SdkHttpRequest;
import software.amazon.awssdk.http.auth.aws.signer.AwsV4HttpSigner;
import software.amazon.awssdk.identity.spi.AwsCredentialsIdentity;

@Configuration
class MediaStorageConfig {
    static final int LINK_SECONDS = 300;

    @Bean
    MediaStorage mediaStorage(Environment env) {
        boolean enabled = env.getProperty("MEDIA_UPLOADS_ENABLED", Boolean.class, false);
        String mode = env.getProperty("MEDIA_STORAGE", "disabled");
        if ("disabled".equals(mode) && !enabled) return null; // Optional<MediaStorage> is empty
        if ("local".equals(mode)) {
            if (!env.matchesProfiles("media-local") || env.matchesProfiles("prod", "production")
                    || !"127.0.0.1".equals(env.getProperty("server.address"))
                    || env.containsProperty("RENDER"))
                throw new IllegalStateException("Local media requires the loopback-only media-local profile");
            int port = env.getProperty("MEDIA_LOCAL_PORT", Integer.class, 55981);
            String key = required(env, "MEDIA_LOCAL_SECRET");
            if (port < 1024 || port > 65535 || key.length() < 32)
                throw new IllegalStateException("Set a valid local media port and a fresh development key");
            // Sign the same request as production. Only this loopback transport uses HTTP.
            return new SignedStorage("127.0.0.1:" + port + "/media-local", "local", key, true);
        }
        if (!"r2".equals(mode)) throw new IllegalStateException("Set MEDIA_STORAGE to disabled, r2 or local");
        String endpoint = required(env, "R2_ENDPOINT").replaceFirst("/$", "");
        String bucket = required(env, "R2_BUCKET");
        if (!endpoint.matches("https://[a-f0-9]{32}(\\.(eu|fedramp))?\\.r2\\.cloudflarestorage\\.com")
            || !bucket.matches("[a-z0-9][a-z0-9-]{1,61}[a-z0-9]"))
            throw new IllegalStateException("Invalid R2 endpoint or bucket");
        return new SignedStorage(endpoint.substring(8) + "/" + bucket,
            required(env, "R2_ACCESS_KEY_ID"), required(env, "R2_SECRET_ACCESS_KEY"), false);
    }

    private String required(Environment env, String name) {
        return Optional.ofNullable(env.getProperty(name)).filter(value -> !value.isBlank())
            .orElseThrow(() -> new IllegalStateException("Missing media configuration: " + name));
    }

    private static final class SignedStorage implements MediaStorage {
        private final String path;
        private final String id;
        private final boolean local;
        private final AwsV4HttpSigner signer = AwsV4HttpSigner.create();
        private final AwsCredentialsIdentity identity;

        SignedStorage(String path, String access, String secret, boolean local) {
            this.path = path;
            this.local = local;
            identity = AwsCredentialsIdentity.create(access, secret);
            try {
                id = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(path.getBytes(StandardCharsets.UTF_8)));
            } catch (NoSuchAlgorithmException ex) {
                throw new IllegalStateException(ex);
            }
        }

        public String id() { return id; }

        public String upload(UUID stagingId, String type, long bytes) {
            return sign(SdkHttpRequest.builder().method(SdkHttpMethod.PUT)
                .uri("https://" + path + "/staging/" + stagingId)
                .putHeader("Content-Type", type)
                .putHeader("Content-Length", Long.toString(bytes))
                .putHeader("If-None-Match", "*").build());
        }

        public String download(UUID objectId, Variant variant) {
            return sign(SdkHttpRequest.builder().method(SdkHttpMethod.GET)
                .uri("https://" + path + "/private/" + objectId + "/" + variant).build());
        }

        private String sign(SdkHttpRequest request) {
            var signed = signer.sign(r -> r.identity(identity).request(request)
                .putProperty(AwsV4HttpSigner.SERVICE_SIGNING_NAME, "s3")
                .putProperty(AwsV4HttpSigner.REGION_NAME, "auto")
                .putProperty(AwsV4HttpSigner.AUTH_LOCATION, AwsV4HttpSigner.AuthLocation.QUERY_STRING)
                .putProperty(AwsV4HttpSigner.EXPIRATION_DURATION, Duration.ofSeconds(LINK_SECONDS))
                .putProperty(AwsV4HttpSigner.PAYLOAD_SIGNING_ENABLED, false)
                .putProperty(AwsV4HttpSigner.DOUBLE_URL_ENCODE, false)
                .putProperty(AwsV4HttpSigner.NORMALIZE_PATH, false));
            String url = signed.request().getUri().toASCIIString();
            return local ? url.replaceFirst("^https://127\\.0\\.0\\.1:", "http://127.0.0.1:") : url;
        }
    }
}
