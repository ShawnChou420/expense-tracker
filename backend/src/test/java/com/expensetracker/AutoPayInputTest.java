package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

class AutoPayInputTest {
    private static final ZoneId SYDNEY = ZoneId.of("Australia/Sydney");
    private static final Instant NOW = Instant.parse("2026-12-12T13:30:00Z");

    private Map<String, Object> payment() {
        return new HashMap<>(Map.of(
            "eventId", "synthetic-id", "occurredAt", NOW.toString(), "source", "APPLE_WALLET",
            "merchant", "Coles 1234", "amountMinor", 1250, "currency", "AUD"));
    }

    private AutoPayInput.Event parse(Map<String, Object> payment) {
        return AutoPayInput.parse(payment, SYDNEY, NOW);
    }

    @Test
    void directSpendingRequiresAnExplicitChoiceAndCompleteAudEvent() {
        var body = payment();
        var purchase = parse(body);
        assertEquals(1250L, purchase.amount());
        assertFalse(purchase.refund());
        assertEquals("REVIEW", purchase.reviewReason(false, false));
        assertNull(purchase.reviewReason(false, true));
        assertEquals("DUPLICATE", purchase.reviewReason(true, true));
        for (String key : List.of("amountMinor", "currency", "merchant", "occurredAt")) {
            var partial = payment();
            partial.remove(key);
            assertTrue(parse(partial).reviewReason(false, true) != null, key);
        }
        body.put("amountMinor", 0);
        assertEquals("AMOUNT", parse(body).reviewReason(false, true));
        body.put("amountMinor", "1250");
        body.put("currency", "usd");
        assertEquals("FOREIGN", parse(body).reviewReason(false, true));
        assertEquals("USD", parse(body).currency());
        body.put("currency", "JPY");
        assertEquals("FOREIGN", parse(body).reviewReason(false, true));
    }

    @Test
    void negativesExplicitFlagsAndRefundMarkersAreNeverAutoBooked() {
        var body = payment();
        body.put("amountMinor", -150);
        assertEquals(150L, parse(body).amount());
        assertEquals("REFUND", parse(body).reviewReason(false, true));
        body.put("amountMinor", 150);
        body.put("refund", true);
        assertTrue(parse(body).refund());
        body.remove("refund");
        for (String merchant : List.of("Refund at Coles", "退款", "返金", "환불")) {
            body.put("merchant", merchant);
            assertEquals("REFUND", parse(body).reviewReason(false, true));
        }
    }

    @Test
    void durableIdentityIgnoresDeliveryTimeAndTimezone() {
        var body = payment();
        var sydney = parse(body);
        var perth = AutoPayInput.parse(body, ZoneId.of("Australia/Perth"), NOW.plusSeconds(3600));
        assertEquals("2026-12-13", sydney.date().toString());
        assertEquals("2026-12-12", perth.date().toString());
        assertEquals(sydney.eventHash(), perth.eventHash());
        assertEquals(sydney.payloadHash(), perth.payloadHash());
        body.remove("occurredAt");
        assertEquals(parse(body).payloadHash(), AutoPayInput.parse(body, SYDNEY, NOW.plusSeconds(3600)).payloadHash());
        assertNotEquals(sydney.payloadHash(), parse(body).payloadHash());
        body.put("merchant", "COLES Griffith");
        assertEquals(sydney.matchHash(42), parse(body).matchHash(42));
        assertNotEquals(sydney.matchHash(42), parse(body).matchHash(43));
    }

    @Test
    void rejectsArbitraryNotificationTextIdentityCardDataAndImpreciseAmounts() {
        for (String field : List.of("userSeq", "email", "card", "merchantLocation", "text",
                "rawText", "token", "category", "directBook", "status", "account")) {
            var body = payment();
            body.put(field, "not accepted");
            assertThrows(ResponseStatusException.class, () -> parse(body));
        }
        for (Object amount : List.of(0.125, "1e8", 100_000_001L, "1 2 3", "AUD", "$10", true)) {
            var body = payment();
            body.put("amountMinor", amount);
            assertThrows(ResponseStatusException.class, () -> parse(body));
        }
        var body = payment();
        body.put("merchant", "card 0000 0000 0000 0000");
        var err = assertThrows(ResponseStatusException.class, () -> parse(body));
        assertFalse(err.getReason().contains("0000"));
        body.remove("merchant");
        body.remove("amountMinor");
        assertEquals(422, assertThrows(ResponseStatusException.class, () -> parse(body)).getStatusCode().value());
    }

    @Test
    void requiresSupportedExplicitReviewValues() {
        var review = new HashMap<String, Object>(Map.of("date", "2026-12-13", "merchant", "Coles",
            "currency", "AUD", "amountMinor", 1250, "category", "GROCERIES", "refund", false, "remember", true));
        assertTrue(AutoPayInput.review(review).remember());
        review.put("currency", "JPY");
        assertThrows(ResponseStatusException.class, () -> AutoPayInput.review(review));
        review.put("currency", "USD");
        review.put("refund", true);
        assertThrows(ResponseStatusException.class, () -> AutoPayInput.review(review));
        review.remove("remember");
        assertTrue(AutoPayInput.review(review).refund());
        review.put("amountMinor", -1250);
        assertThrows(ResponseStatusException.class, () -> AutoPayInput.review(review));
    }

    @Test
    void identityCannotCrossBetweenDeviceSessionAndLegacyCredentials() {
        String code = QuickEntryService.newSecret(AutoPayDevices.CODE_PREFIX);
        String token = QuickEntryService.newSecret(AutoPayDevices.TOKEN_PREFIX);
        assertTrue(AutoPayDevices.CODE.matcher(code).matches());
        assertTrue(AutoPayDevices.TOKEN.matcher(token).matches());
        assertFalse(AutoPayDevices.TOKEN.matcher(code).matches());
        assertFalse(QuickEntryService.TOKEN.matcher(token).matches());
        assertTrue(token.length() < 40);
        assertNotEquals(token, QuickEntryService.newSecret(AutoPayDevices.TOKEN_PREFIX));
    }

    @Test
    void legacyAndV3IssueBothRequireVerificationWhileLegacyUseDoesNot() {
        var db = mock(JdbcTemplate.class);
        when(db.queryForObject(contains("email_verified_at IS NOT NULL"), eq(Boolean.class), eq(7L))).thenReturn(false);
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> new QuickEntryService(db).issue(7L)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> new AutoPayDevices(db, null, new AutoPayThrottle(), true).requestCode(7L, Map.of())).getStatusCode());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, assertThrows(ResponseStatusException.class,
            () -> new AutoPayDevices(db, null, new AutoPayThrottle(), false).requestCode(7L, Map.of())).getStatusCode());
    }

    @Test
    void refusesToGuessMalformedLegacyAmounts() {
        for (String text : List.of("12bad34", "unrelated 5", "12,3", "1 234", "10.5.5", "JPY 10"))
            assertThrows(ResponseStatusException.class, () -> QuickEntryService.parseAmountCents(text));
    }
}
