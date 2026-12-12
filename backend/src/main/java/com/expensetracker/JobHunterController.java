package com.expensetracker;

import static com.expensetracker.AdminController.requireAdmin;
import static com.expensetracker.JobProfile.check;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/admin/job-hunter")
public class JobHunterController {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final JobAi ai;

    JobHunterController(JdbcTemplate db, ObjectMapper json, JobAi ai) {
        this.db = db;
        this.json = json;
        this.ai = ai;
    }

    record Preferences(int version, JobProfile profile) {}
    record Snapshot(long id, UUID key, OffsetDateTime searched, JsonNode job, JobFit fit, JobAi.Review review) {}
    record Dashboard(Preferences preferences, boolean aiEnabled, List<Snapshot> jobs, List<JsonNode> history) {}
    record Summary(String runId, String searchedAt, boolean partial, int added, int updated,
                   int unchanged, int ignored, JsonNode sources) {}
    record Result(boolean replay, JsonNode summary) {}

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String,String>> safeError(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode())
            .body(Map.of("detail", Objects.toString(error.getReason(),"請檢查輸入資料")));
    }

    private Preferences preferences(long user) {
        return db.query("""
            SELECT version, preferences::text FROM job_profile WHERE user_seq=? ORDER BY version DESC LIMIT 1
            """, (rs,n) -> new Preferences(rs.getInt(1),json.readValue(rs.getString(2),JobProfile.class)),user)
            .stream().findFirst().orElse(new Preferences(0,null));
    }

    private void lock(long user) {
        db.queryForObject("SELECT seq FROM user_info WHERE seq=? FOR UPDATE",Long.class,user);
    }

    private List<Snapshot> listings(long user, JobProfile profile) {
        var reviews = ai.cached(user);
        return db.query("""
            SELECT DISTINCT ON (job_key) id,job_key,searched_at,listing::text
            FROM job_snapshot WHERE user_seq=? ORDER BY job_key,searched_at DESC,id DESC
            """, (rs,n) -> {
                JsonNode job = json.readTree(rs.getString(4));
                JobAi.Review review = profile == null ? null : reviews.get(ai.key(JobAi.input(profile,job)));
                return new Snapshot(rs.getLong(1),rs.getObject(2,UUID.class),rs.getObject(3,OffsetDateTime.class),
                    job,profile == null ? null : JobFit.evaluate(job,profile,review),review);
            },user);
    }

    @GetMapping
    Dashboard dashboard(Authentication auth) {
        long user = requireAdmin(auth);
        var current = preferences(user);
        return new Dashboard(current,ai.enabled(),listings(user,current.profile),
            db.query("SELECT summary::text FROM job_run WHERE user_seq=? ORDER BY searched_at DESC LIMIT 30",
                (rs,n) -> json.readTree(rs.getString(1)),user));
    }

    @PostMapping("/preview")
    Map<UUID,JobFit> preview(Authentication auth, @RequestBody JobProfile profile) {
        long user = requireAdmin(auth);
        profile.validate();
        Map<UUID,JobFit> result = new HashMap<>();
        for (var row : listings(user,profile)) result.put(row.key,row.fit);
        return result;
    }

    @PutMapping("/profile")
    @Transactional
    public Preferences save(Authentication auth, @RequestBody Preferences request) {
        long user = requireAdmin(auth);
        check(request.profile != null,"請填寫條件");
        request.profile.validate();
        lock(user);
        if (preferences(user).version != request.version)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"條件已在其他裝置更新，請重新載入");
        db.update("INSERT INTO job_profile(user_seq,version,preferences) VALUES (?,?,?::jsonb)",
            user,request.version+1,json.writeValueAsString(request.profile));
        return new Preferences(request.version+1,request.profile);
    }

    @PostMapping("/import")
    @Transactional
    public Result ingest(Authentication auth, @RequestBody JsonNode root,
                         @RequestParam(defaultValue="true") boolean preview) {
        long user = requireAdmin(auth);
        var batch = JobBatch.read(root);
        if (!preview) lock(user);
        String digest = JobAi.digest(json.writeValueAsString(root));
        var prior = db.query("""
            SELECT digest,summary::text FROM job_run WHERE user_seq=? AND run_id=?
            """, (rs,n) -> {
                if (!digest.equals(rs.getString(1)))
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"run_id 已使用且內容不同，請核對批次");
                return new Result(true,json.readTree(rs.getString(2)));
            },user,batch.runId());
        if (!prior.isEmpty()) return prior.getFirst();

        // 保留歷次出現過的來源別名，避免跨平台更新後漏掉舊的識別碼。
        Map<String,UUID> aliases = new HashMap<>();
        Map<UUID,JsonNode> latest = new HashMap<>();
        if (!batch.listings().isEmpty()) db.query("""
            SELECT job_key,listing::text FROM job_snapshot WHERE user_seq=? ORDER BY searched_at,id
            """, rs -> {
                UUID key = rs.getObject(1,UUID.class);
                JsonNode value = json.readTree(rs.getString(2));
                latest.put(key,value);
                for (String identity : JobBatch.identities(value)) aliases.put(identity,key);
            },user);
        Map<UUID,JsonNode> changes = new LinkedHashMap<>();
        Set<UUID> seen = new HashSet<>();
        int added = 0;
        int updated = 0;
        for (var listing : batch.listings()) {
            var matches = listing.identities().stream().map(aliases::get).filter(Objects::nonNull).distinct().toList();
            check(matches.size() <= 1, "來源對應多個既有職缺，請檢查網址與職缺 ID");
            UUID key = matches.isEmpty() ? UUID.randomUUID() : matches.getFirst();
            check(seen.add(key),"同一職缺在批次內重複出現");
            if (listing.data().equals(latest.get(key))) continue;
            if (matches.isEmpty()) added++;
            else updated++;
            changes.put(key,listing.data());
        }
        var summary = new Summary(batch.runId(),batch.searched().toString(),batch.partial(),added,updated,
            batch.listings().size()-changes.size(),batch.ignored(),batch.sources());
        if (!preview) {
            db.update("INSERT INTO job_run(user_seq,run_id,searched_at,digest,summary) VALUES (?,?,?,?,?::jsonb)",
                user,batch.runId(),batch.searched(),digest,json.writeValueAsString(summary));
            changes.forEach((key,data) -> db.update("""
                INSERT INTO job_snapshot(user_seq,run_id,job_key,searched_at,listing) VALUES (?,?,?,?,?::jsonb)
                """, user,batch.runId(),key,batch.searched(),json.writeValueAsString(data)));
        }
        return new Result(false,json.valueToTree(summary));
    }

    @PostMapping("/analyze/{id}")
    JobAi.Review analyze(Authentication auth, @PathVariable long id) {
        long user = requireAdmin(auth);
        var current = preferences(user);
        check(current.profile != null,"請先儲存條件");
        JsonNode job = db.query("SELECT listing::text FROM job_snapshot WHERE user_seq=? AND id=?",
            (rs,n) -> json.readTree(rs.getString(1)),user,id).stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,"找不到職缺"));
        return ai.analyze(user,JobAi.input(current.profile,job));
    }
}
