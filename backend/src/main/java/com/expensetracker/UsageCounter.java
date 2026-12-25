package com.expensetracker;

import jakarta.annotation.PreDestroy;
import java.sql.Date;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * 功能使用次數（usage_daily），會員與訪客都算。
 *
 * <p>次數先累積在記憶體，每小時最多寫一次資料庫，沒有新資料就不連線，避免訪客瀏覽讓資料庫無法休眠。
 * 主機突然中止時最多少算一小時，這裡只看趨勢，可以接受。
 */
@Service
public class UsageCounter {
    private static final Logger log = LoggerFactory.getLogger(UsageCounter.class);
    private static final ZoneId ZONE = ZoneId.of("Australia/Sydney");
    static final int RETENTION_DAYS = 400;
    static final int MAX_ITEMS = 40;
    static final int MAX_USES = 200;

    /** 事件 → 允許的細項；空集合代表不收細項。前端名單在 src/domain/usageEvents.js，兩邊要一致 */
    static final Map<String, Set<String>> ALLOWED = Map.of(
        "open", Set.of("web", "ios", "android"),
        "page", Set.of("dashboard", "finances", "journey", "more", "ledger", "payroll", "trips", "expenses",
            "shopping", "stats", "autopay", "account"),
        "tool", Set.of("add", "diary", "shift", "copy", "profile", "goals", "budget", "report", "jobs", "categories",
            "transfer", "appearance", "hide", "email", "expense", "trip", "register", "login",
            "income", "rates", "work-setup", "fill-week", "change-currency",
            "payslip-import", "visa-setup"),
        "funnel", Set.of("guest_home_view", "salary_calculated", "pay_rate_completed", "saving_goal_configured",
            "journey_configured", "signup_prompt_shown", "signup_prompt_dismissed", "signup_cta_clicked",
            "signup_started", "login_required", "guest_import_started", "guest_import_completed",
            "guest_import_failed"));

    record Key(LocalDate day, String audience, String event, String detail) {}

    private final JdbcTemplate db;
    private Map<Key, Long> pending = new HashMap<>();

    UsageCounter(JdbcTemplate db) {
        this.db = db;
    }

    /** 名單以外的項目直接略過（舊版 App 可能還在送），回傳收下幾項 */
    int add(boolean member, List<?> items) {
        LocalDate today = LocalDate.now(ZONE);
        int accepted = 0;
        for (Object item : items.subList(0, Math.min(items.size(), MAX_ITEMS))) {
            if (!(item instanceof Map<?, ?> row) || !(row.get("event") instanceof String event)
                || !(row.get("detail") instanceof String detail) || !(row.get("uses") instanceof Integer uses)) continue;
            if (uses < 1 || !ALLOWED.getOrDefault(event, Set.of()).contains(detail)) continue;
            Key key = new Key(today, member ? "MEMBER" : "GUEST", event, detail);
            synchronized (this) {
                pending.merge(key, (long) Math.min(uses, MAX_USES), Long::sum);
            }
            accepted++;
        }
        return accepted;
    }

    @Scheduled(fixedDelay = 3_600_000, initialDelay = 3_600_000)
    void flush() {
        Map<Key, Long> batch;
        synchronized (this) {
            if (pending.isEmpty()) return;
            batch = pending;
            pending = new HashMap<>();
        }
        try {
            // 整批在同一個語句序列裡累加；失敗就放回去，下次再寫
            db.batchUpdate("""
                INSERT INTO usage_daily(day, audience, event, detail, uses) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (day, audience, event, detail) DO UPDATE SET uses = usage_daily.uses + EXCLUDED.uses
                """, batch.entrySet().stream().map(entry -> new Object[] {
                    Date.valueOf(entry.getKey().day()), entry.getKey().audience(), entry.getKey().event(),
                    entry.getKey().detail(), entry.getValue() }).toList());
        } catch (RuntimeException failure) {
            log.warn("Usage flush failed code={}", failure.getClass().getSimpleName());
            synchronized (this) {
                batch.forEach((key, uses) -> pending.merge(key, uses, Long::sum));
            }
            return;
        }
        try {
            db.update("DELETE FROM usage_daily WHERE day < ?", Date.valueOf(LocalDate.now(ZONE).minusDays(RETENTION_DAYS)));
        } catch (RuntimeException failure) {
            log.warn("Usage purge failed code={}", failure.getClass().getSimpleName());
        }
    }

    @PreDestroy
    void stop() {
        flush();
    }

    /** 後台用：近 days 天各功能次數，以及每天開啟次數 */
    Map<String, Object> summary(int days) {
        flush(); // 管理員正在看，資料庫本來就醒著，順便把最新次數寫進去
        Date from = Date.valueOf(LocalDate.now(ZONE).minusDays(days - 1L));
        var items = db.query("""
            SELECT event, detail, sum(uses) FILTER (WHERE audience = 'GUEST') AS guest,
              sum(uses) FILTER (WHERE audience = 'MEMBER') AS member
            FROM usage_daily WHERE day >= ? GROUP BY event, detail ORDER BY sum(uses) DESC, event, detail
            """, (rs, row) -> Map.<String, Object>of("event", rs.getString("event"), "detail", rs.getString("detail"),
                "guest", rs.getLong("guest"), "member", rs.getLong("member")), from);
        var daily = db.query("""
            SELECT day, sum(uses) FILTER (WHERE audience = 'GUEST') AS guest,
              sum(uses) FILTER (WHERE audience = 'MEMBER') AS member
            FROM usage_daily WHERE day >= ? AND event = 'open' GROUP BY day ORDER BY day
            """, (rs, row) -> Map.<String, Object>of("day", rs.getDate("day").toLocalDate().toString(),
                "guest", rs.getLong("guest"), "member", rs.getLong("member")), from);
        return Map.of("days", days, "items", items, "daily", daily);
    }
}
