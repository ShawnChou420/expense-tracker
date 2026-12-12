package com.expensetracker;

import static com.expensetracker.JobProfile.check;
import java.math.BigDecimal;
import java.net.URI;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** JSON v1 邊界。費用進入資料庫前轉成 cents，外部申請與回覆不自動採用。 */
final class JobBatch {
    record Listing(ObjectNode data, Set<String> identities) {}
    record Batch(String runId, OffsetDateTime searched, List<Listing> listings, JsonNode sources,
                 boolean partial, int ignored) {}

    static Batch read(JsonNode root) {
        check(root.isObject() && root.toString().length() <= 500_000, "JSON 須為物件且不超過 50 萬字");
        check("1.0.0".equals(root.path("schema_version").asString("")), "僅支援 schema_version 1.0.0");
        String runId = required(root, "run_id", "");
        check(!"example-only".equals(runId), "請匯入實際搜尋批次，不能使用 Page 範例");
        OffsetDateTime time;
        try {
            time = OffsetDateTime.parse(root.path("searched_at").asString(""));
            ZoneId.of(root.path("timezone").asString(""));
        } catch (Exception e) {
            throw invalid("searched_at 須含時區，timezone 須為有效時區");
        }
        for (String k : List.of("source_runs", "jobs", "applications", "events"))
            check(root.path(k).isArray() && root.path(k).size() <= 100, k + " 須是最多 100 筆的陣列");
        Set<String> successful = new HashSet<>();
        boolean partial = root.path("source_runs").isEmpty();
        for (var s : root.path("source_runs")) {
            String platform = required(s, "platform", "source_runs.");
            String status = required(s, "status", "source_runs.");
            if (!List.of("success","ok","complete","completed").contains(status.toLowerCase(Locale.ROOT))) partial = true;
            else successful.add(platform.toLowerCase(Locale.ROOT));
        }
        for (String name : List.of("seek","indeed","linkedin","jora","workforce australia"))
            if (successful.stream().noneMatch(k -> k.startsWith(name))) partial = true;
        List<Listing> jobs = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (var node : root.path("jobs")) {
            String path = "jobs[" + jobs.size() + "].";
            check(node.isObject() && node.toString().length() <= 35_000, path + "職缺資料過大或無效");
            var job = (ObjectNode) node.deepCopy();
            required(job,"title",path);
            required(job,"job_id",path);
            check(List.of("whv","it").contains(required(job,"track",path)), path + "track 須為 whv 或 it");
            check(job.path("sources").isArray() && !job.path("sources").isEmpty(), path + "sources 不可空白");
            for (var s : job.path("sources")) {
                required(s,"platform",path + "sources.");
                canonical(s.path("url").asString(""), path);
            }
            if (job.hasNonNull("visa")) {
                var visa = job.path("visa");
                check(visa.isObject(),path + "visa 須為物件");
                if (visa.hasNonNull("evidence_url")) canonical(visa.path("evidence_url").asString(""),path + "visa.");
                if (visa.hasNonNull("eligibility"))
                    check(List.of("eligible","ineligible","conditional","unknown").contains(visa.path("eligibility").asString("")),
                        path + "visa.eligibility 無效");
            }
            if (job.hasNonNull("listing_status"))
                check(List.of("active","closed","unknown").contains(job.path("listing_status").asString("")),
                    path + "listing_status 無效");
            if (job.hasNonNull("fit")) {
                var fit = job.path("fit");
                check(fit.isObject(),path + "fit 須為物件");
                if (fit.hasNonNull("reasons")) {
                    check(fit.path("reasons").isArray(),path + "fit.reasons 須為陣列");
                    for (var reason : fit.path("reasons"))
                        check(reason.isString(),path + "fit.reasons 須為文字陣列");
                }
            }
            if (job.hasNonNull("salary")) {
                check(job.path("salary").isObject(), path + "salary 格式錯誤");
                var salary = (ObjectNode) job.path("salary");
                check("AUD".equals(salary.path("currency").asString("")), path + "salary.currency 須為 AUD");
                check(!salary.hasNonNull("super_included") || salary.path("super_included").isBoolean(),
                    path + "salary.super_included 須為布林值或 null");
                money(salary, "min", path + "salary.");
                money(salary, "max", path + "salary.");
                if (salary.hasNonNull("min_cents") || salary.hasNonNull("max_cents"))
                    check(List.of("hour","week","year").contains(salary.path("period").asString("")), path + "salary.period 無效");
                if (salary.hasNonNull("min_cents") && salary.hasNonNull("max_cents"))
                    check(salary.path("max_cents").asInt() >= salary.path("min_cents").asInt(), path + "薪資區間顛倒");
            }
            money(job, "estimated_weekly_rent", path);
            JsonNode hours = job.path("hours_per_week");
            if (job.hasNonNull("hours_per_week"))
                check(hours.isNumber() && hours.asDouble() > 0 && hours.asDouble() <= 168, path + "hours_per_week 無效");
            var ids = identities(job);
            check(Collections.disjoint(seen, ids), path + "同批有重複職缺，請合併後重試");
            seen.addAll(ids);
            jobs.add(new Listing(job,ids));
        }
        return new Batch(runId,time,jobs,root.path("source_runs"),partial,
            root.path("applications").size() + root.path("events").size());
    }

    private static String required(JsonNode n, String key, String path) {
        var field = n.path(key);
        String text = field.asString("").strip();
        check(field.isString() && !text.isEmpty() && text.length() <= 160, path + key + " 須為 1–160 字");
        return text;
    }

    private static void money(ObjectNode obj, String key, String path) {
        obj.remove(key + "_cents");
        if (!obj.hasNonNull(key)) return;
        var amount = obj.remove(key);
        try {
            check(amount.isNumber(), path + key + " 須為 AUD 數字或 null");
            int cents = new BigDecimal(amount.asString()).movePointRight(2).intValueExact();
            check(cents > 0, path + key + " 未知請填 null");
            obj.put(key + "_cents", cents);
        } catch (ArithmeticException e) {
            throw invalid(path + key + " 金額過大或超過兩位小數");
        }
    }

    static Set<String> identities(JsonNode job) {
        Set<String> ids = new HashSet<>();
        ids.add("job:" + job.path("job_id").asString("").strip());
        for (var s : job.path("sources")) {
            ids.add("url:" + canonical(s.path("url").asString(""), ""));
            String source = s.path("source_job_id").asString("").strip();
            if (!source.isEmpty()) ids.add("id:" + s.path("platform").asString().strip().toLowerCase(Locale.ROOT) + ":" + source);
        }
        return ids;
    }

    private static String canonical(String raw, String path) {
        try {
            URI url = URI.create(raw).normalize();
            if (raw.length() > 2048 || url.getHost() == null || url.getUserInfo() != null ||
                (url.getRawPath().replace("/", "").isEmpty() && url.getRawQuery() == null) ||
                !"https".equalsIgnoreCase(url.getScheme()) && !"http".equalsIgnoreCase(url.getScheme()))
                throw new IllegalArgumentException();
            String query = Arrays.stream(Objects.toString(url.getRawQuery(), "").split("&"))
                .filter(k -> !k.startsWith("utm_") && !k.startsWith("fbclid=")).sorted()
                .collect(java.util.stream.Collectors.joining("&"));
            return url.getHost().toLowerCase(Locale.ROOT) + url.getRawPath().replaceFirst("/$", "") + "?" + query;
        } catch (IllegalArgumentException e) {
            throw invalid(path + "請提供獨立職缺的完整 HTTP(S) 網址");
        }
    }

    private static org.springframework.web.server.ResponseStatusException invalid(String message) {
        return new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,message);
    }
}
