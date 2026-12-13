package com.expensetracker;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import tools.jackson.databind.ObjectMapper;

/** The API origin is fixed. Never follow redirects with the key, recipient or message. */
final class MailResend {
    private static final URI ENDPOINT = URI.create("https://api.resend.com/emails");
    private final HttpClient http;
    private final ObjectMapper json;
    private final String key;
    private final String from;

    MailResend(String key, String from, ObjectMapper json) {
        this(key, from, json, HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(4)).build());
    }

    MailResend(String key, String from, ObjectMapper json, HttpClient http) {
        this.key = key;
        this.from = from;
        this.json = json;
        this.http = http;
    }

    UUID send(UUID dispatchId, String to, MailTemplate.Message mail) throws InterruptedException {
        String body = json.writeValueAsString(Map.of(
            "from", from, "to", List.of(to), "subject", mail.subject(),
            "text", mail.text(), "html", mail.html(),
            "tags", List.of(Map.of("name", "dispatch", "value", dispatchId.toString()))));
        HttpRequest request = HttpRequest.newBuilder(ENDPOINT)
            .timeout(Duration.ofSeconds(8))
            .header("Authorization", "Bearer " + key)
            .header("Content-Type", "application/json")
            .header("Idempotency-Key", "et/" + dispatchId)
            .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        // A timeout may mean the provider already accepted it. Keep body and idempotency key identical.
        for (int attempt = 0; attempt < 3; attempt++) {
            int waitSeconds = 1 << attempt;
            try {
                var response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
                int status = response.statusCode();
                if (status >= 200 && status < 300) {
                    return UUID.fromString(json.readTree(response.body()).path("id").asString(""));
                }
                if (status == 429) {
                    var after = response.headers().firstValue("retry-after").orElse("1");
                    if (!after.matches("[0-9]{1,2}") || Integer.parseInt(after) > 5) break;
                    waitSeconds = Math.max(waitSeconds, Integer.parseInt(after));
                } else if (status < 500 && status != 408 && status != 409) {
                    break;
                }
            } catch (IOException ignored) {
                // Do not log exceptions containing HTTP payloads or credentials.
            }
            if (attempt < 2) Thread.sleep(Duration.ofSeconds(waitSeconds));
        }
        throw new IllegalStateException("Email provider unavailable");
    }
}
