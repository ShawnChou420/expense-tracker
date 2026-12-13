package com.expensetracker;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api")
class LifeController {
    static final Set<String> ZONES = Set.of("Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane",
        "Australia/Perth", "Australia/Hobart", "Australia/Adelaide", "Australia/Darwin", "Australia/Broken_Hill",
        "Australia/Lord_Howe", "Australia/Eucla");
    private static final Set<String> GOALS = Set.of("save", "travel", "english", "friends", "visa", "explore");
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final ThemeService themes;
    record Selection(String id, long revision) {}
    record Journey(LocalDate arrivalDate, LocalDate departureDate, String currentCity, List<String> goals) {}
    record Profile(String timeZone, Journey journey) {}
    record Preferences(String theme, String timeZone, Journey journey, ThemeService.Catalog catalog,
                       LifeTools tools, long toolsRevision) {}
    record ToolChange(LifeTools tools, long revision) {}
    record Journal(String date, String mood, String excerpt) {}

    LifeController(JdbcTemplate db, ObjectMapper json, ThemeService themes) {
        this.db = db;
        this.json = json;
        this.themes = themes;
    }

    @GetMapping("/admin/themes")
    Map<String,Object> adminThemes() {
        return Map.of("catalog", themes.catalog(true), "history", themes.history());
    }

    @PutMapping("/admin/themes")
    ThemeService.Catalog publish(Authentication auth, @RequestBody ThemeService.Change change) {
        return themes.publish(LedgerController.owner(auth), change);
    }

    @GetMapping("/life/preferences")
    Preferences get(Authentication auth) {
        var catalog = themes.catalog(false);
        var preferences = db.query("""
            SELECT theme_override, time_zone, life_journey, life_tools, tools_revision FROM user_preferences WHERE user_seq = ?
            """, (rs, i) -> new Preferences(rs.getString(1), rs.getString(2),
                rs.getString(3) == null ? null : json.readValue(rs.getString(3), Journey.class), catalog,
                rs.getString(4) == null ? LifeTools.empty() : json.readValue(rs.getString(4), LifeTools.class),
                rs.getLong(5)),
            LedgerController.owner(auth));
        return preferences.isEmpty() ? new Preferences(null, null, null, catalog, LifeTools.empty(), 0) : preferences.getFirst();
    }

    @PutMapping("/life/tools")
    @org.springframework.transaction.annotation.Transactional
    ToolChange saveTools(Authentication auth, @RequestBody ToolChange change) {
        if (change == null || change.tools == null || change.revision < 0) throw invalid();
        long owner = LedgerController.owner(auth);
        String value = json.writeValueAsString(change.tools.validated());
        db.update("INSERT INTO user_preferences(user_seq) VALUES (?) ON CONFLICT (user_seq) DO NOTHING", owner);
        if (db.update("""
            UPDATE user_preferences SET life_tools = ?::jsonb, tools_revision = tools_revision + 1,
              updated_at = now() WHERE user_seq = ? AND tools_revision = ?
            """, value, owner, change.revision) != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "TOOLS_CHANGED");
        return new ToolChange(change.tools, change.revision + 1);
    }

    @PutMapping("/life/theme")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void choose(Authentication auth, @RequestBody Selection selection) {
        themes.choose(LedgerController.owner(auth), selection.id(), selection.revision());
    }

    static void validate(Profile profile) {
        if (profile == null || profile.timeZone == null || !ZONES.contains(profile.timeZone)) throw invalid();
        Journey journey = profile.journey;
        if (journey == null) return;
        if (journey.currentCity == null || journey.currentCity.length() > 60
            || journey.currentCity.codePoints().anyMatch(Character::isISOControl)
            || journey.goals == null || journey.goals.size() > GOALS.size()
            || journey.goals.stream().anyMatch(it -> it == null || !GOALS.contains(it))
            || (journey.arrivalDate != null && journey.departureDate != null
                && journey.arrivalDate.isAfter(journey.departureDate))) throw invalid();
    }

    static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_PROFILE");
    }

    @PutMapping("/life/profile")
    Profile save(Authentication auth, @RequestBody Profile profile) {
        validate(profile);
        db.update("""
            INSERT INTO user_preferences(user_seq, time_zone, life_journey) VALUES (?, ?, ?::jsonb)
            ON CONFLICT(user_seq) DO UPDATE SET time_zone = EXCLUDED.time_zone,
              life_journey = EXCLUDED.life_journey, updated_at = now()
            """, LedgerController.owner(auth), profile.timeZone,
            profile.journey == null ? null : json.writeValueAsString(profile.journey));
        return profile;
    }

    @GetMapping("/life/month")
    List<Journal> month(Authentication auth, @RequestParam String month) {
        YearMonth yearMonth;
        try { yearMonth = YearMonth.parse(month); }
        catch (Exception malformed) { throw invalid(); }
        return db.query("""
            SELECT journal_date, mood, left(content,120) FROM daily_journal
            WHERE user_seq = ? AND journal_date BETWEEN ? AND ? ORDER BY journal_date DESC
            """, (rs, i) -> new Journal(rs.getDate(1).toLocalDate().toString(), rs.getString(2), rs.getString(3)),
            LedgerController.owner(auth), yearMonth.atDay(1), yearMonth.atEndOfMonth());
    }
}
