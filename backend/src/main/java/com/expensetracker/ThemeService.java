package com.expensetracker;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
class ThemeService {
    static final Set<String> BUILT_IN = Set.of("classic", "passport", "minimal", "adventure", "rpg");
    record Item(String id, Boolean published) {}
    record Catalog(long revision, String defaultId, List<Item> items) {}
    record Change(long revision, String defaultId, List<Item> items) {}
    record Publication(long admin, String at, Map<?, ?> details) {}
    private final JdbcTemplate db;
    private final ObjectMapper json;

    ThemeService(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    static void validate(Change change) {
        if (change == null || change.defaultId == null || change.items == null
            || change.items.size() != BUILT_IN.size()) throw invalid();
        var ids = new HashSet<String>();
        var published = new HashSet<String>();
        for (Item item : change.items) {
            if (item == null || item.id == null || !BUILT_IN.contains(item.id)
                || !ids.add(item.id) || item.published == null) throw invalid();
            if (item.published) published.add(item.id);
        }
        if (!published.contains("classic") || !published.contains(change.defaultId)) throw invalid();
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "THEME_INVALID");
    }

    /** One query gives the caller one consistent revision, even during a publication. */
    Catalog catalog(boolean admin) {
        record Row(long revision, String defaultId, Item item) {}
        var rows = db.query("""
            SELECT r.revision, r.default_id, c.theme_id, c.published
            FROM theme_release r CROSS JOIN theme_catalog c
            WHERE c.access_level = 'FREE' AND (c.published OR ?)
            ORDER BY c.sort_order
            """, (rs, i) -> new Row(rs.getLong(1), rs.getString(2), new Item(rs.getString(3), rs.getBoolean(4))), admin);
        if (rows.isEmpty()) return new Catalog(0, "classic", List.of(new Item("classic", true)));
        return new Catalog(rows.getFirst().revision, rows.getFirst().defaultId, rows.stream().map(Row::item).toList());
    }

    static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "THEME_REVISION_CHANGED");
    }

    @Transactional
    public Catalog publish(long admin, Change change) {
        validate(change);
        int changed = db.update("""
            UPDATE theme_release SET revision = revision + 1, default_id = ?, changed_at = now()
            WHERE singleton AND revision = ?
            """, change.defaultId, change.revision);
        if (changed != 1) throw conflict();
        for (int index = 0; index < change.items.size(); index++) {
            var item = change.items.get(index);
            if (db.update("UPDATE theme_catalog SET sort_order = ?, published = ? WHERE theme_id = ? AND access_level = 'FREE'",
                    index, item.published, item.id) != 1) throw invalid();
        }
        Catalog published = catalog(true);
        db.update("""
            INSERT INTO admin_audit_log(admin_seq, action, reason, result, details, request_id)
            VALUES (?, 'THEME_PUBLISHED', 'Appearance settings', 'SUCCESS', ?::jsonb, ?)
            """, admin, json.writeValueAsString(published), RequestTiming.currentRequestId());
        return published;
    }

    List<Publication> history() {
        return db.query("""
            SELECT admin_seq, occurred_at, details FROM admin_audit_log
            WHERE action = 'THEME_PUBLISHED' ORDER BY occurred_at DESC LIMIT 20
            """, (rs, row) -> new Publication(rs.getLong(1), rs.getTimestamp(2).toInstant().toString(),
                   json.readValue(rs.getString(3), Map.class)));
    }

    @Transactional
    public void choose(long owner, String id, long revision) {
        if (id != null && !BUILT_IN.contains(id)) throw invalid();
        Long version = db.queryForObject("SELECT revision FROM theme_release WHERE singleton FOR SHARE", Long.class);
        if (version == null || version != revision) throw conflict();
        if (id != null && !Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM theme_catalog WHERE theme_id = ? AND published AND access_level = 'FREE')
                """, Boolean.class, id))) throw conflict();
        db.update("""
            INSERT INTO user_preferences(user_seq, theme_override) VALUES (?, ?)
            ON CONFLICT(user_seq) DO UPDATE SET theme_override = EXCLUDED.theme_override, updated_at = now()
            """, owner, id);
    }
}
