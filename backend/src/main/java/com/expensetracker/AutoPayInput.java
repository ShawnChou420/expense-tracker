package com.expensetracker;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Only accept the small, structured subset a shortcut can actually supply. Never store raw input. */
final class AutoPayInput {
    static final String SOURCE = "APPLE_WALLET";
    private static final Set<String> EVENT_FIELDS = Set.of(
        "eventId", "occurredAt", "amountMinor", "currency", "merchant", "source", "refund");
    private static final Pattern REFUND_MARKER = Pattern.compile(
        "(?iu)\\b(refund(?:ed)?|reversal|reversed|chargeback)\\b|退款|退費|返金|キャンセル|환불|취소");
    private static final Pattern SENSITIVE = Pattern.compile(
        "(?iu)[\\p{Cntrl}\\p{Cf}\\p{Cs}]|(?:\\d[ -]?){12,}|\\b(?:apd|apc|qe|etp)_[a-z0-9]{20,}|\\bBearer\\s|://");

    private AutoPayInput() {}

    static ResponseStatusException bad() {
        // Do not put user-supplied fragments in error text, logs or shortcut notifications.
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "AUTOPAY_INVALID");
    }

    static void only(Map<String, Object> body, Set<String> keys) {
        if (body == null || !keys.containsAll(body.keySet())) throw bad();
    }

    static String text(Object value, int max) {
        if (value == null) return "";
        if (!(value instanceof String s) || s.length() > max || SENSITIVE.matcher(s).find()) throw bad();
        return s.strip().replaceAll("\\s+", " ");
    }

    static UUID optionalId(Object value) {
        if (value == null) return null;
        if (!(value instanceof String s) || s.length() != 36) throw bad();
        try {
            UUID id = UUID.fromString(s);
            if (!id.toString().equalsIgnoreCase(s)) throw bad();
            return id;
        } catch (IllegalArgumentException e) {
            throw bad();
        }
    }

    static boolean flag(Object value) {
        if (value instanceof Boolean flag) return flag;
        throw bad();
    }

    /** Numeric text from Shortcuts may be empty. Never coerce decimal dollars into integer cents. */
    static Long amount(Object value) {
        if (value == null || "".equals(value)) return null;
        if (!(value instanceof Integer || value instanceof Long || value instanceof String)) throw bad();
        String digits = value.toString();
        if (!digits.matches("-?[0-9]{1,9}")) throw bad();
        long cents = Long.parseLong(digits);
        if (Math.abs(cents) > LedgerController.MAX_EXPENSE_CENTS) throw bad();
        return cents == 0 ? null : cents;
    }

    record Event(String eventHash, String payloadHash, Instant time, LocalDate date, Long amount,
                 String currency, String merchant, boolean refund, boolean timeMissing) {
        String matchHash(long owner) {
            if (merchant.isBlank() || currency.isEmpty() || amount == null) return null;
            return QuickEntryService.hash(owner + "|" + currency + "|" + amount + "|"
                + MerchantCategoryRuleController.merchantKey(merchant));
        }

        String reviewReason(boolean nearMatch, boolean direct) {
            if (nearMatch) return "DUPLICATE";
            if (refund) return "REFUND";
            if (amount == null) return "AMOUNT";
            if (currency.isEmpty()) return "CURRENCY";
            if (!"AUD".equals(currency)) return "FOREIGN";
            if (merchant.isEmpty()) return "MERCHANT";
            if (timeMissing) return "TIME";
            return direct ? null : "REVIEW";
        }
    }

    static Event parse(Map<String, Object> body, ZoneId zone, Instant now) {
        only(body, EVENT_FIELDS);
        if (!SOURCE.equals(body.get("source")) || !(body.get("eventId") instanceof String id)
            || !id.matches("[A-Za-z0-9_-]{8,100}")) throw bad();
        String merchant = text(body.get("merchant"), 120);
        String currency = text(body.get("currency"), 3).toUpperCase(Locale.ROOT);
        if (!currency.isEmpty() && !currency.matches("[A-Z]{3}")) throw bad();
        Long signed = amount(body.get("amountMinor"));
        if (merchant.isEmpty() && signed == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "AUTOPAY_MANUAL");
        }
        boolean refund = flag(body.getOrDefault("refund", false))
            || (signed != null && signed < 0) || REFUND_MARKER.matcher(merchant).find();
        String supplied = text(body.get("occurredAt"), 40);
        Instant time;
        try {
            time = supplied.isEmpty() ? now : OffsetDateTime.parse(supplied).toInstant();
        } catch (DateTimeParseException exception) {
            throw bad();
        }
        if (time.isBefore(Instant.parse("1999-12-31T00:00:00Z"))
                || time.isAfter(Instant.parse("2101-01-01T23:59:59Z"))) throw bad();
        LocalDate local = time.atZone(zone).toLocalDate();
        if (local.isBefore(LocalDay.MIN) || local.isAfter(LocalDay.MAX)) throw bad();
        // A missing timestamp stays missing in the fingerprint, even on a next-day retry.
        String fingerprint = (supplied.isEmpty() ? "" : time.toString()) + "|" + signed + "|"
            + currency + "|" + refund + "|" + merchant;
        return new Event(QuickEntryService.hash(id), QuickEntryService.hash(fingerprint),
            time, local, signed == null ? null : Math.abs(signed), currency, merchant, refund, supplied.isEmpty());
    }

    record Review(LocalDate date, long amount, String currency, String merchant, String category,
                  boolean refund, boolean remember) {}

    static Review review(Map<String, Object> body) {
        only(body, Set.of("date", "amountMinor", "currency", "merchant", "category", "refund", "remember"));
        Long cents = amount(body.get("amountMinor"));
        String merchant = text(body.get("merchant"), 120);
        String currency = text(body.get("currency"), 3);
        String category = text(body.get("category"), 30);
        boolean refund = flag(body.get("refund"));
        boolean remember = flag(body.getOrDefault("remember", false));
        if (cents == null || cents <= 0 || !FinancialEntryController.CURRENCIES.contains(currency)
                || !QuickExpenseParser.CATEGORY_GROUPS.containsKey(category)
                || (remember && (merchant.isEmpty() || refund))) throw bad();
        return new Review(LocalDay.parse(body.get("date"), "date"), cents, currency, merchant,
            category, refund, remember);
    }
}
