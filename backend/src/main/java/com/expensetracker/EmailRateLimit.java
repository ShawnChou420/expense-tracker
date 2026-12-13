package com.expensetracker;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Bounded per-instance source limits supplement the transactionally enforced account and target limits. */
@Component
final class EmailRateLimit {
    static final int SENDS_PER_HOUR = 30;
    static final int CHECKS_PER_HOUR = 120;
    private static final int MAX_BUCKETS = 10_000;
    private final Map<String, ArrayDeque<Long>> attempts = new HashMap<>();

    void send(String ip) { require("send:" + ip, SENDS_PER_HOUR); }
    void check(String ip) { require("check:" + ip, CHECKS_PER_HOUR); }

    private synchronized void require(String key, int count) {
        long now = Instant.now().getEpochSecond();
        var bucket = attempts.get(key);
        if (bucket == null) {
            if (attempts.size() >= MAX_BUCKETS) throw limited();
            bucket = new ArrayDeque<>();
            attempts.put(key, bucket);
        }
        while (!bucket.isEmpty() && bucket.getFirst() <= now - 3600) bucket.removeFirst();
        if (bucket.size() >= count) throw limited();
        bucket.addLast(now);
    }

    @Scheduled(fixedDelay = 300_000)
    synchronized void purge() {
        long cutoff = Instant.now().getEpochSecond() - 3600;
        attempts.values().removeIf(bucket -> bucket.isEmpty() || bucket.getLast() <= cutoff);
    }

    static ResponseStatusException limited() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "請稍後再試");
    }
}
