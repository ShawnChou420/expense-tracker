package com.expensetracker;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Shared by sign-in and linking, independent of email delivery and password quotas. */
@Component
final class GoogleAuthRateLimit {
    private static final int HOURLY_LIMIT = 60;
    private static final int MAX_BUCKETS = 10_000;
    private final Map<String, ArrayDeque<Long>> attempts = new HashMap<>();

    synchronized void check(String source) {
        long now = Instant.now().getEpochSecond();
        var bucket = attempts.get(source);
        if (bucket == null) {
            if (attempts.size() >= MAX_BUCKETS) throw limited();
            bucket = new ArrayDeque<>();
            attempts.put(source, bucket);
        }
        while (!bucket.isEmpty() && bucket.getFirst() <= now - 3600) bucket.removeFirst();
        if (bucket.size() >= HOURLY_LIMIT) throw limited();
        bucket.addLast(now);
    }

    @Scheduled(fixedDelay = 300_000)
    synchronized void purge() {
        long cutoff = Instant.now().getEpochSecond() - 3600;
        attempts.values().removeIf(bucket -> bucket.isEmpty() || bucket.getLast() <= cutoff);
    }

    private static GoogleAuthError limited() {
        return new GoogleAuthError(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED", "請稍後再試");
    }
}
