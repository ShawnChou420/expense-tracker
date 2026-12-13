package com.expensetracker;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Verify the exact body before parsing. No recipient, subject or provider diagnostics are logged or saved. */
@Service
final class EmailWebhook {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final byte[] key;

    EmailWebhook(JdbcTemplate db, ObjectMapper json, @Value("${RESEND_WEBHOOK_SECRET:}") String secret) {
        this.db = db;
        this.json = json;
        this.key = decodeKey(secret);
    }

    static byte[] decodeKey(String secret) {
        if (secret == null || !secret.startsWith("whsec_")) return null;
        try {
            byte[] bytes = Base64.getDecoder().decode(secret.substring(6));
            return bytes.length >= 16 ? bytes : null;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    static boolean valid(byte[] key, String id, String timestamp, String signature, byte[] body, long now) {
        if (key == null || id == null || timestamp == null || signature == null || body == null
            || !id.matches("[a-zA-Z0-9_-]{1,128}") || !timestamp.matches("[0-9]{1,12}")
            || Math.abs(now - Long.parseLong(timestamp)) > 300 || signature.length() > 2048) return false;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            mac.update((id + "." + timestamp + ".").getBytes(StandardCharsets.UTF_8));
            byte[] expected = mac.doFinal(body);
            for (String part : signature.split(" ")) {
                if (!part.startsWith("v1,")) continue;
                try {
                    if (MessageDigest.isEqual(expected, Base64.getDecoder().decode(part.substring(3)))) return true;
                } catch (IllegalArgumentException ignored) {
                    // Another v1 signature may be valid during key rotation.
                }
            }
            return false;
        } catch (GeneralSecurityException unavailable) {
            return false;
        }
    }

    boolean authentic(String id, String timestamp, String signature, byte[] body) {
        return valid(key, id, timestamp, signature, body, Instant.now().getEpochSecond());
    }

    void receive(String id, String timestamp, String signature, byte[] body) {
        if (key == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (!authentic(id, timestamp, signature, body))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid signature");
        JsonNode event;
        try {
            event = json.readTree(body);
        } catch (RuntimeException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid event");
        }
        String delivery = switch (event.path("type").asString("")) {
            case "email.bounced", "email.suppressed", "email.complained" -> "BOUNCED";
            case "email.failed" -> "FAILED";
            case "email.delivery_delayed" -> "DELAYED";
            case "email.delivered" -> "DELIVERED";
            default -> null;
        };
        if (delivery == null) return;
        var data = event.path("data");
        UUID providerId = parseId(data.path("email_id").asString(""));
        UUID dispatch = parseId(data.path("tags").path("dispatch").asString(""));
        if (providerId == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid event");
        // Handle duplicates, events out of order, and a webhook arriving before the HTTP send returns.
        db.update("""
            UPDATE email_verification_link SET delivery = ?, provider_id = ?
            WHERE (provider_id = ? OR (provider_id IS NULL AND id = ?))
              AND consumed_at IS NULL AND invalidated_at IS NULL AND delivery <> ?
              AND delivery <> 'BOUNCED' AND (delivery <> 'FAILED' OR ? = 'BOUNCED')
              AND (delivery <> 'DELIVERED' OR ? IN ('BOUNCED', 'FAILED'))
            """, delivery, providerId, providerId, dispatch, delivery, delivery, delivery);
    }

    private static UUID parseId(String value) {
        try { return UUID.fromString(value); }
        catch (IllegalArgumentException ignored) { return null; }
    }
}
