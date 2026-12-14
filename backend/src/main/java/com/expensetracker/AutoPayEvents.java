package com.expensetracker;

import static com.expensetracker.AutoPayDevices.conflict;
import static com.expensetracker.AutoPayDevices.missing;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** A pending event is never a paid expense. Ledger write and event transition commit together. */
@Service
class AutoPayEvents {
    private final JdbcTemplate db;
    private final AutoPayDevices devices;
    private final LedgerController ledger;
    private final FinancialEntryController entries;
    private final MerchantCategoryRuleController rules;
    private final ActivityLog activity;

    AutoPayEvents(JdbcTemplate db, AutoPayDevices devices, LedgerController ledger,
                  FinancialEntryController entries, MerchantCategoryRuleController rules,
                  ActivityLog activity) {
        this.db = db;
        this.devices = devices;
        this.ledger = ledger;
        this.entries = entries;
        this.rules = rules;
        this.activity = activity;
    }

    /** A write-only caller gets the same receipt even after owner edits or undoes the entry. */
    record Receipt(UUID receipt, String result) {}

    @Transactional
    Receipt submit(String header, String address, Map<String, Object> body) {
        AutoPayDevices.Device device = devices.authenticate(header, address);
        if (!device.tested())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "AUTOPAY_TEST_REQUIRED");
        long owner = device.owner();
        AutoPayInput.Event event = AutoPayInput.parse(body, device.zone(), Instant.now());
        List<Receipt> existing = db.query("""
            SELECT id, payload_hash, initial_result FROM autopay_event
            WHERE user_seq = ? AND source = ? AND event_hash = ?
            """, (rs, row) -> {
                if (!event.payloadHash().equals(rs.getString("payload_hash"))) throw conflict();
                return new Receipt(rs.getObject("id", UUID.class), rs.getString("initial_result"));
            }, owner, AutoPayInput.SOURCE, event.eventHash());
        if (!existing.isEmpty()) return existing.getFirst();
        String match = event.matchHash(owner);
        Timestamp when = Timestamp.from(event.time());
        // 和舊版捷徑共用同一把鎖，避免兩邊同時入帳同一筆消費。
        if (event.amount() != null)
            db.queryForList("SELECT pg_advisory_xact_lock(?)", QuickEntryController.lockKey(owner,
                MerchantCategoryRuleController.merchantKey(event.merchant()) + "|" + event.amount()));
        boolean ledgerNear = event.amount() != null && QuickEntryService.findRecentAutoExpense(
            db, owner, event.amount(), event.merchant(), QuickEntryController.DUPLICATE_WINDOW_SECONDS) != null;
        boolean near = ledgerNear || (match != null && Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM autopay_event
                WHERE user_seq = ? AND match_hash = ? AND status IN ('PENDING','BOOKED')
                AND occurred_at BETWEEN ?::timestamptz - interval '2 minutes'
                                    AND ?::timestamptz + interval '2 minutes')
            """, Boolean.class, owner, match, when, when)));
        String reason = event.reviewReason(near, device.direct());
        String result = reason == null ? "BOOKED" : "PENDING";
        var rule = MerchantCategoryRuleController.lookup(db, owner, event.merchant());
        String category = rule.orElseGet(() -> QuickEntryService.categorize(event.merchant()))[1];
        UUID id = db.queryForObject("""
            INSERT INTO autopay_event(user_seq, device_id, source, event_hash, payload_hash, match_hash,
                occurred_at, local_date, amount_minor, currency, merchant, category, suspected_refund,
                reason, initial_result, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING') RETURNING id
            """, UUID.class, owner, device.id(), AutoPayInput.SOURCE, event.eventHash(), event.payloadHash(),
            match, when, event.date(), event.amount(), event.currency(), event.merchant(), category,
            event.refund(), reason, result);
        Boolean first = db.queryForObject("""
            UPDATE autopay_device SET first_event_at = coalesce(first_event_at, now()), last_event_at = now()
            WHERE user_seq = ? AND id = ? RETURNING first_event_at = last_event_at
            """, Boolean.class, owner, device.id());
        if (Boolean.TRUE.equals(first)) activity.success(owner, "AUTOPAY_FIRST_EVENT", Map.of());
        if (reason == null) {
            var review = new AutoPayInput.Review(event.date(), event.amount(), event.currency(),
                event.merchant(), category, false, false);
            book(owner, id, review, event.time(), rule.isPresent() ? "MERCHANT_RULE" :
                "OTHER".equals(category) ? "DEFAULT" : "KEYWORD");
        }
        return new Receipt(id, result);
    }

    record Pending(UUID id, Instant occurredAt, LocalDate date, Long amountMinor, String currency,
                   String merchant, String category, boolean refund, String reason) {}
    record Booked(UUID id, String ledgerId, String ledgerKind, LocalDate date, Long amountMinor,
                  String currency, String merchant, String category, boolean refund, boolean canUndo) {}

    /** Bounded page. History reads the current ledger, never a stale copy of private details. */
    @Transactional(readOnly = true)
    Map<String, Object> inbox(long owner, int offset, boolean compact) {
        if (offset < 0) throw AutoPayInput.bad();
        Integer total = db.queryForObject(
            "SELECT count(*) FROM autopay_event WHERE user_seq = ? AND status = 'PENDING'", Integer.class, owner);
        if (compact) return Map.of("pendingCount", total);
        List<Pending> items = db.query("""
            SELECT id, occurred_at, local_date, amount_minor, currency, merchant, category, suspected_refund, reason
            FROM autopay_event WHERE user_seq = ? AND status = 'PENDING'
            ORDER BY received_at DESC, id DESC LIMIT 20 OFFSET ?
            """, (rs, row) -> new Pending(rs.getObject("id", UUID.class),
                AutoPayDevices.time(rs, "occurred_at"), rs.getDate("local_date").toLocalDate(),
                rs.getObject("amount_minor", Long.class), rs.getString("currency"), rs.getString("merchant"),
                rs.getString("category"), rs.getBoolean("suspected_refund"), rs.getString("reason")),
            owner, offset);
        List<Booked> recent = db.query("""
            SELECT a.id, a.ledger_id, a.ledger_kind, coalesce(e.expense_date, f.entry_date) AS entry_day,
                coalesce(e.amount_cents, f.original_amount_minor) AS cents,
                coalesce(e.currency, f.currency) AS code,
                coalesce(e.record_json->>'title', f.title, '') AS label, coalesce(e.category, f.category) AS cat,
                coalesce(f.classification = 'REFUND', false) AS refund,
                (coalesce(e.update_time, f.updated_at) = a.resolved_at) AS unchanged
            FROM autopay_event a
            LEFT JOIN expense_record e ON a.ledger_kind = 'EXPENSE' AND e.user_seq = a.user_seq AND e.client_id = a.ledger_id
            LEFT JOIN financial_entry f ON a.ledger_kind = 'FINANCIAL' AND f.user_seq = a.user_seq AND f.client_id = a.ledger_id
            WHERE a.user_seq = ? AND a.status = 'BOOKED' AND (e.seq IS NOT NULL OR f.entry_id IS NOT NULL)
            ORDER BY a.resolved_at DESC LIMIT 10
            """, (rs, row) -> new Booked(rs.getObject("id", UUID.class), rs.getString("ledger_id"),
                rs.getString("ledger_kind"), rs.getDate("entry_day").toLocalDate(), rs.getLong("cents"),
                rs.getString("code"), rs.getString("label"), rs.getString("cat"),
                rs.getBoolean("refund"), rs.getBoolean("unchanged")), owner);
        return Map.of("pendingCount", total, "items", items, "recent", recent);
    }

    private record Item(String status, Instant time, String ledgerId, String kind, Timestamp resolvedAt) {}

    private Item item(long owner, UUID id) {
        devices.lock(owner);
        List<Item> items = db.query("""
            SELECT status, occurred_at, ledger_id, ledger_kind, resolved_at FROM autopay_event
            WHERE user_seq = ? AND id = ? FOR UPDATE
            """, (rs, row) -> new Item(rs.getString("status"), AutoPayDevices.time(rs, "occurred_at"),
                rs.getString("ledger_id"), rs.getString("ledger_kind"), rs.getTimestamp("resolved_at")), owner, id);
        if (items.isEmpty()) throw missing();
        return items.getFirst();
    }

    @Transactional
    void confirm(long owner, UUID id, Map<String, Object> body) {
        Item item = item(owner, id);
        if ("BOOKED".equals(item.status())) return;
        if (!"PENDING".equals(item.status())) throw conflict();
        book(owner, id, AutoPayInput.review(body), item.time(), "MANUAL");
    }

    @Transactional
    void dismiss(long owner, UUID id) {
        Item item = item(owner, id);
        if ("DISMISSED".equals(item.status())) return;
        if (!"PENDING".equals(item.status())) throw conflict();
        finish(owner, id, "DISMISSED", null, null);
    }

    @Transactional
    void undo(long owner, UUID id) {
        Item item = item(owner, id);
        if ("UNDONE".equals(item.status())) return;
        if (!"BOOKED".equals(item.status())) throw conflict();
        // Preserve later edits made through the normal ledger, including recurring bills.
        int deleted = db.update("EXPENSE".equals(item.kind()) ? """
            DELETE FROM expense_record WHERE user_seq = ? AND client_id = ? AND update_time = ?
                AND record_json->>'source' = 'APPLE_PAY'
            """ : """
            DELETE FROM financial_entry WHERE user_seq = ? AND client_id = ? AND updated_at = ?
            """, owner, item.ledgerId(), item.resolvedAt());
        if (deleted != 1) throw conflict();
        finish(owner, id, "UNDONE", null, null);
        activity.success(owner, "AUTOPAY_UNDONE", Map.of());
    }

    private void finish(long owner, UUID id, String status, String ledgerId, String kind) {
        db.update("""
            UPDATE autopay_event SET status = ?, ledger_id = ?, ledger_kind = ?, resolved_at = now(),
                amount_minor = NULL, currency = NULL, merchant = NULL, category = NULL,
                suspected_refund = false, reason = NULL
            WHERE user_seq = ? AND id = ?
            """, status, ledgerId, kind, owner, id);
    }

    private void book(long owner, UUID id, AutoPayInput.Review review, Instant time, String categorySource) {
        Authentication auth = new UsernamePasswordAuthenticationToken(owner, null, List.of());
        String group = QuickExpenseParser.CATEGORY_GROUPS.get(review.category());
        String ledgerId = "autopay-" + UUID.randomUUID();
        String label = review.merchant().isEmpty() ? "Apple Pay" : review.merchant();
        var body = new HashMap<String, Object>();
        body.put("id", ledgerId);
        body.put("date", review.date().toString());
        body.put("title", label);
        body.put("category", review.refund() ? "REFUND" : review.category());
        body.put("currency", review.currency());
        body.put("note", "");
        if (review.remember()) {
            rules.save(auth, Map.of("merchant", review.merchant(), "category", review.category(), "group", group));
        }
        if (review.refund() || !"AUD".equals(review.currency())) {
            // Foreign spend and refunds use financial_entry. No invented exchange rates.
            body.put("amountMinor", review.amount());
            body.put("type", review.refund() ? "INCOME" : "EXPENSE");
            body.put("status", "SETTLED");
            entries.save(auth, ledgerId, body);
            finish(owner, id, "BOOKED", ledgerId, "FINANCIAL");
        } else {
            String now = Instant.now().toString();
            body.put("amountCents", review.amount());
            body.put("group", group);
            body.put("status", "PAID");
            body.put("frequency", "NONE");
            body.put("paidDates", List.of());
            body.put("createdAt", now);
            body.put("updatedAt", now);
            body.put("merchant", review.merchant());
            body.put("transactionAt", time.toString());
            body.put("source", "APPLE_PAY");
            body.put("paymentMethod", "CARD");
            body.put("categorySource", categorySource);
            body.put("needsReview", false);
            ledger.saveExpense(auth, ledgerId, body);
            finish(owner, id, "BOOKED", ledgerId, "EXPENSE");
        }
        activity.success(owner, "AUTOPAY_BOOKED", Map.of("direct", !"MANUAL".equals(categorySource)));
    }
}
