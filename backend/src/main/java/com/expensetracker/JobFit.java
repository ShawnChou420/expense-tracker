package com.expensetracker;

import java.util.*;
import tools.jackson.databind.JsonNode;

/** 先檢查必要條件，再看證據覆蓋率。缺少資料不能推算出合格。 */
record JobFit(String priority, Integer score, int coverage, Map<String,Integer> components,
              List<String> reasons, int preference) {
    private static final Map<String,Integer> WEIGHTS = Map.of(
        "visa",25, "skills",25, "pay",20, "location",15, "career",15);
    private static final Map<String,String> STATES = Map.of(
        "tas","tasmania","nsw","new south wales","vic","victoria","wa","western australia",
        "qld","queensland","sa","south australia","nt","northern territory","act","australian capital territory");

    private static final class Rules {
        final List<String> reasons = new ArrayList<>();
        int preference;
        boolean excluded;
        boolean verify;

        void test(String mode, Boolean matches, String label) {
            if ("any".equals(mode)) return;
            if (Boolean.TRUE.equals(matches)) { preference++; return; }
            reasons.add(label + (matches == null ? "待確認" : "不符合"));
            if ("must".equals(mode)) {
                if (matches == null) verify = true;
                else excluded = true;
            } else if (matches != null) preference--;
        }
    }

    static JobFit evaluate(JsonNode job, JobProfile p, JobAi.Review review) {
        var rules = new Rules();
        var track = p.track(job.path("track").asString());
        if (!track.enabled()) rules.test("must",false,"求職路線");
        if ("closed".equals(job.path("listing_status").asString(""))) rules.test("must", false, "職缺開放狀態");
        else if (!"active".equals(job.path("listing_status").asString(""))) rules.test("must",null,"職缺是否開放");
        var visa = job.path("visa");
        String eligibility = visa.path("eligibility").asString("");
        boolean evidenced = !visa.path("requirement_text").asString("").isBlank() &&
            !visa.path("evidence_url").asString("").isBlank() &&
            !p.visa().isBlank() && p.visa().strip().equalsIgnoreCase(visa.path("subclass").asString(""));
        boolean eligible = evidenced && eligibility.equals("eligible");
        Boolean work = null;
        if (eligible) work = true;
        else if (evidenced && eligibility.equals("ineligible")) work = false;
        rules.test("must",work,"工作權");
        var salary = job.path("salary");
        boolean comparable = track.period().equals(salary.path("period").asString("")) &&
            salary.path("super_included").isBoolean() && !salary.path("super_included").asBoolean();
        if (track.payCents() != null) {
            Boolean pay = null;
            if (comparable && salary.path("min_cents").asInt(0) >= track.payCents()) pay = true;
            else if (comparable && salary.path("max_cents").asInt(Integer.MAX_VALUE) < track.payCents()) pay = false;
            rules.test(track.payMode(),pay,"最低薪資（未含 super）");
        }
        if (track.hours() != null)
            rules.test(track.hoursMode(), job.hasNonNull("hours_per_week") ?
                job.path("hours_per_week").asDouble() >= track.hours() : null, "每週工時");
        if (p.rentCents() != null)
            rules.test(p.rentMode(), job.hasNonNull("estimated_weekly_rent_cents") ?
                job.path("estimated_weekly_rent_cents").asInt() <= p.rentCents() : null,"房租");
        String city = job.path("location").path("city").asString("").strip();
        String state = job.path("location").path("state").asString("").strip().toLowerCase(Locale.ROOT);
        if (!p.regions().isEmpty()) {
            boolean found = p.regions().stream().anyMatch(r -> r.strip().equalsIgnoreCase(city) ||
                r.strip().equalsIgnoreCase(state) || r.strip().equalsIgnoreCase(STATES.get(state)));
            Boolean location = found || !city.isEmpty() && !state.isEmpty() ? found : null;
            rules.test(p.regionMode(),location,"目標地區");
        }
        String label = (job.path("title").asString("") + " " + job.path("employer").asString("")).toLowerCase(Locale.ROOT);
        for (String word : p.exclude().split("[,，、\\n]"))
            if (!word.isBlank() && label.contains(word.strip().toLowerCase(Locale.ROOT)))
                rules.test("must",false,"排除詞「" + word.strip() + "」");

        Map<String,Integer> parts = new LinkedHashMap<>();
        JsonNode original = job.path("fit").path("components");
        for (var e : WEIGHTS.entrySet()) {
            var value = original.path(e.getKey());
            if (value.isIntegralNumber() && value.asDouble() >= 0 && value.asDouble() <= e.getValue())
                parts.put(e.getKey(),value.asInt());
        }
        if (!eligible) parts.remove("visa");
        if (!salary.hasNonNull("min_cents") && !salary.hasNonNull("max_cents") && !job.hasNonNull("hours_per_week"))
            parts.remove("pay");
        if (city.isEmpty() && state.isEmpty()) parts.remove("location");
        if (review != null && review.skills() != null) parts.put("skills",review.skills());
        int known = parts.keySet().stream().mapToInt(WEIGHTS::get).sum();
        int points = parts.values().stream().mapToInt(Integer::intValue).sum();
        double percent = known == 0 ? 0 : 100.0 * points / known;
        if (known < 80) rules.reasons.add("證據覆蓋低於 80%");
        String priority = rules.excluded ? "excluded" : rules.verify || known < 80 ? "verify" :
            percent >= 85 ? "top" : percent >= 70 ? "consider" : percent >= 55 ? "backup" : "low";
        return new JobFit(priority,known == 0 ? null : (int)Math.round(percent),known,parts,rules.reasons,rules.preference);
    }
}
