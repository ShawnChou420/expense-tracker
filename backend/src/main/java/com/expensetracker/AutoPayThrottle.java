package com.expensetracker;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Short-lived per-instance protection for unauthenticated traffic. Retains no raw IPs or tokens. */
@Component
final class AutoPayThrottle {
    private static final int MAX_BUCKETS = 4096;
    private final Map<String, Integer> buckets = new HashMap<>();
    private long window;

    synchronized void limit(String scope, String identity, int max) {
        long minute = Instant.now().getEpochSecond() / 60;
        if (minute != window) {
            buckets.clear();
            window = minute;
        }
        String key = scope + ":" + QuickEntryService.hash(identity);
        int count = buckets.getOrDefault(key, 0);
        if ((count == 0 && buckets.size() >= MAX_BUCKETS) || count >= max) throw busy();
        buckets.put(key, count + 1);
    }

    static ResponseStatusException busy() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "AUTOPAY_SLOW_DOWN");
    }
}
