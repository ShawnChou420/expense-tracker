package com.expensetracker;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * Two-phase, account-scoped transfer. Preview has no side effects. Re-evaluate the exact same
 * ordered payload and conflict set under a repeatable snapshot before applying it. All writes
 * join this transaction, including the receipt. No browser-supplied SQL identifiers or URLs.
 */
@RestController
@RequestMapping("/api/life/import")
class GuestTransferController {
    record Item(String type, Map<String,Object> data) {}
    record Draft(String requestId, List<Item> items, String preview, Boolean consent) {}
    record Summary(String preview, int imported, int skipped, Map<String,Integer> byType,
                   Map<String,Integer> kept, boolean replayed) {}
    private record Plan(Summary summary, List<Item> writes, String hash) {}
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final LedgerController ledger;
    private final FinanceController finance;
    private final TransportController transport;
    private final FinancialEntryController entries;
    private final DailyJournalController journals;
    private final DailyTaskController tasks;
    private final WorkProfileController profile;
    private final LeaveBlackoutController leave;
    private final BlackoutNoticeController notices;
    private final VisaJourneyController visa;
    private final ShoppingListController shopping;
    private final PayslipImportController payslips;
    private final LifeController life;

    GuestTransferController(JdbcTemplate db, ObjectMapper json, LedgerController ledger, FinanceController finance,
        TransportController transport, FinancialEntryController entries, DailyJournalController journals,
        DailyTaskController tasks, WorkProfileController profile, LeaveBlackoutController leave,
        BlackoutNoticeController notices, VisaJourneyController visa, ShoppingListController shopping,
        PayslipImportController payslips, LifeController life) {
        this.db = db;
        this.json = json;
        this.ledger = ledger;
        this.finance = finance;
        this.transport = transport;
        this.entries = entries;
        this.journals = journals;
        this.tasks = tasks;
        this.profile = profile;
        this.leave = leave;
        this.notices = notices;
        this.visa = visa;
        this.shopping = shopping;
        this.payslips = payslips;
        this.life = life;
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_IMPORT");
    }
    private static ResponseStatusException changed() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "IMPORT_CHANGED");
    }
    private static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static final Map<String,String> KEY_QUERIES = Map.ofEntries(
        Map.entry("expense", "SELECT client_id FROM expense_record WHERE user_seq = ?"),
        Map.entry("entry", "SELECT client_id FROM financial_entry WHERE user_seq = ?"),
        Map.entry("work", "SELECT client_id FROM work_shift_info WHERE user_seq = ?"),
        Map.entry("passenger", "SELECT client_id FROM passenger WHERE user_seq = ?"),
        Map.entry("trip", "SELECT client_id FROM trip WHERE user_seq = ?"),
        Map.entry("notice", "SELECT client_id FROM leave_blackout_notice WHERE user_seq = ?"),
        Map.entry("shopping", "SELECT client_id FROM shopping_list_item WHERE user_seq = ?"),
        Map.entry("blackout", "SELECT block_date::text FROM leave_blackout WHERE user_seq = ?"),
        Map.entry("journal", "SELECT journal_date::text FROM daily_journal WHERE user_seq = ?"),
        Map.entry("payslip", "SELECT file_sha256 FROM payslip_import WHERE user_seq = ?")
    );
    private static final Set<String> SINGLETONS = Set.of("payRates","payProfile","weeklyBudget","savingGoal",
        "workDayTarget","visa","journey","tools");

    private Set<String> configured(long owner) {
        return new HashSet<>(db.queryForList("""
            SELECT 'pay' WHERE EXISTS (SELECT FROM salary_setting_info WHERE user_seq = ?)
                                OR EXISTS (SELECT FROM work_profile WHERE user_seq = ?)
            UNION ALL SELECT 'visa' WHERE EXISTS (SELECT FROM visa_journey WHERE user_seq = ?)
            UNION ALL SELECT 'savingGoal' WHERE EXISTS (SELECT FROM saving_goal WHERE user_seq = ?)
            UNION ALL SELECT 'weeklyBudget' FROM user_preferences WHERE user_seq = ? AND weekly_budget_cents IS NOT NULL
            UNION ALL SELECT 'workDayTarget' FROM user_preferences WHERE user_seq = ? AND work_day_target IS NOT NULL
            UNION ALL SELECT 'journey' FROM user_preferences WHERE user_seq = ? AND (life_journey IS NOT NULL OR time_zone IS NOT NULL)
            UNION ALL SELECT 'tools' FROM user_preferences WHERE user_seq = ? AND tools_revision > 0
            """, String.class, owner, owner, owner, owner, owner, owner, owner, owner));
    }

    private static String identity(Item item) {
        if (SINGLETONS.contains(item.type)) return item.type;
        Object value = switch(item.type) {
            case "blackout", "journal" -> item.data.get("date");
            case "payslip" -> item.data.get("fileSha256") == null ? item.data.get("id") : item.data.get("fileSha256");
            case "expense","entry","work","passenger","trip","notice","shopping","task" -> item.data.get("id");
            default -> throw invalid();
        };
        if (value == null || !String.valueOf(value).matches("[a-zA-Z0-9_:-]{1,100}")) throw invalid();
        return String.valueOf(value);
    }

    private Plan prepare(Authentication auth, Draft draft, boolean writing) {
        if (draft == null || draft.requestId == null || !draft.requestId.matches("[a-zA-Z0-9_-]{8,90}")
            || draft.items == null || draft.items.isEmpty() || draft.items.size() > 400) throw invalid();
        long owner = LedgerController.owner(auth);
        var verified = db.queryForList("SELECT email_verified_at IS NOT NULL FROM user_info "
            + "WHERE seq = ? AND account_status = 'ACTIVE'" + (writing ? " FOR UPDATE" : ""), Boolean.class, owner);
        if (verified.isEmpty() || !verified.getFirst())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "VERIFY_EMAIL_FIRST");

        String digest = hash(owner + "|" + draft.requestId + "|" + json.writeValueAsString(draft.items));
        var results = db.query("SELECT content_hash, imported, skipped FROM guest_import_receipt WHERE user_seq=? AND request_id=?",
            (rs, i) -> new Plan(new Summary(null,rs.getInt(2),rs.getInt(3),Map.of(),Map.of(),true),List.of(),rs.getString(1)),
            owner, draft.requestId);
        if (!results.isEmpty()) {
            if (!digest.equals(results.getFirst().hash)) throw changed();
            return results.getFirst();
        }

        Map<String,Set<String>> keys = new HashMap<>();
        Set<String> member = configured(owner);
        var seen = new HashSet<String>();
        var writes = new ArrayList<Item>();
        var skipped = new HashMap<String,Integer>();
        var counts = new HashMap<String,Integer>();
        var signature = new StringBuilder(digest);
        Set<String> workStarts = new HashSet<>();
        Set<String> shoppingPromos = new HashSet<>();
        if (draft.items.stream().anyMatch(item -> item != null && "work".equals(item.type))) {
            workStarts.addAll(db.queryForList("SELECT work_date::text || 'T' || to_char(start_time,'HH24:MI') FROM work_shift_info WHERE user_seq = ?",String.class,owner));
        }
        if (draft.items.stream().anyMatch(item -> item != null && "shopping".equals(item.type))) {
            shoppingPromos.addAll(db.queryForList("""
                SELECT i.promotion_seq::text FROM shopping_list_item i JOIN shopping_list l ON l.seq=i.list_seq
                WHERE i.user_seq=? AND l.status='ACTIVE' AND i.promotion_seq IS NOT NULL
                """,String.class,owner));
        }
        for (Item item : draft.items) {
            if (item == null || item.type == null || item.data == null) throw invalid();
            String key = identity(item);
            if (!seen.add(item.type + ":" + key)) throw invalid();
            String lookup = KEY_QUERIES.get(item.type);
            boolean keep = lookup == null ?
                member.contains(item.type.startsWith("pay") ? "pay" : item.type) :
                keys.computeIfAbsent(item.type, type -> new HashSet<>(db.queryForList(lookup, String.class, owner))).contains(key);
            if ("work".equals(item.type)) keep |= !workStarts.add(item.data.get("workDate")+"T"+item.data.get("startTime"));
            if ("shopping".equals(item.type) && item.data.get("promotionId") != null)
                keep |= !shoppingPromos.add(String.valueOf(item.data.get("promotionId")));
            signature.append(keep ? '0' : '1');
            if (keep) skipped.merge(item.type,1,Integer::sum);
            else {
                writes.add(item);
                counts.merge(item.type,1,Integer::sum);
            }
        }
        var summary = new Summary(hash(signature.toString()), writes.size(), draft.items.size()-writes.size(), counts, skipped, false);
        return new Plan(summary, writes, digest);
    }

    @PostMapping("/preview")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 15)
    Summary preview(Authentication auth, @RequestBody Draft draft) {
        return prepare(auth,draft,false).summary;
    }

    @PostMapping
    @Transactional(isolation = Isolation.REPEATABLE_READ, timeout = 30)
    Summary apply(Authentication auth, @RequestBody Draft draft) {
        if (draft == null || !Boolean.TRUE.equals(draft.consent) || draft.preview == null) throw invalid();
        Plan plan = prepare(auth, draft, true);
        if (plan.summary.replayed) return plan.summary;
        if (!plan.summary.preview.equals(draft.preview)) throw changed();
        String list = null;
        for (Item item : plan.writes) {
            var data = item.data;
            String key = identity(item);
            switch(item.type) {
                case "expense" -> ledger.saveExpense(auth, key, data);
                case "work" -> ledger.saveWorkRecord(auth, key, data);
                case "entry" -> entries.save(auth, key, data);
                case "passenger" -> transport.savePassenger(auth, key, data);
                case "trip" -> transport.saveTrip(auth, key, data);
                case "notice" -> notices.save(auth, key, data);
                case "blackout" -> leave.save(auth, key, data);
                case "journal" -> journals.save(auth, key, data);
                case "task" -> addTask(auth, data);
                case "shopping" -> {
                    if (list == null) list = String.valueOf(shopping.open(auth, Map.of()).get("id"));
                    shopping.addItem(auth, list, data);
                }
                case "payRates" -> finance.saveSalaryRates(auth, data);
                case "payProfile" -> profile.save(auth, data);
                case "weeklyBudget" -> finance.saveWeeklyBudget(auth, data);
                case "workDayTarget" -> finance.saveWorkDayTarget(auth, data);
                case "savingGoal" -> finance.saveGoal(auth, data);
                case "visa" -> visa.save(auth, data);
                case "payslip" -> {
                    var slip = new HashMap<>(data);
                    slip.put("recordDeposit",false);
                    payslips.create(auth,slip);
                }
                case "journey" -> life.save(auth, json.convertValue(data, LifeController.Profile.class));
                case "tools" -> life.saveTools(auth, new LifeController.ToolChange(json.convertValue(data, LifeTools.class),0));
                default -> throw invalid();
            }
        }
        db.update("INSERT INTO guest_import_receipt(user_seq,request_id,content_hash,imported,skipped) VALUES(?,?,?,?,?)",
            LedgerController.owner(auth),draft.requestId,plan.hash,plan.summary.imported,plan.summary.skipped);
        return plan.summary;
    }

    private void addTask(Authentication auth, Map<String,Object> data) {
        long id = ((Number)tasks.create(auth,data).get("id")).longValue();
        if (Boolean.TRUE.equals(data.get("completed"))) tasks.update(auth,id,Map.of("completed",true));
        if (data.get("completions") instanceof List<?> dates) {
            if (dates.size()>400) throw invalid();
            for (Object day : dates) {
                if (!(day instanceof String)) throw invalid();
                tasks.update(auth,id,Map.of("completed",true,"occurrenceDate",day));
            }
        }
    }
}
