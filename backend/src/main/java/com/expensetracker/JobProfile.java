package com.expensetracker;

import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

record JobProfile(String goal, List<String> regions, String regionMode, String currentCity,
                  LocalDate available, LocalDate relocate, String visa, String transport,
                  String english, Integer rentCents, String rentMode, String exclude, String notes,
                  Track whv, Track it) {
    record Track(boolean enabled, String roles, String skills, Integer payCents, String period,
                 String payMode, Integer hours, String hoursMode, String shifts, String contract) {
        void validate() {
            check(List.of("hour", "week", "year").contains(period == null ? "" : period), "請指定薪資單位");
            mode(payMode);
            mode(hoursMode);
            check(payCents == null || payCents > 0, "薪資必須大於零");
            check(hours == null || hours > 0 && hours <= 168, "每週工時必須介於 1 至 168");
            lengths(roles, skills, shifts, contract);
        }
    }

    Track track(String name) { return "it".equals(name) ? it : whv; }

    void validate() {
        check(goal != null && Set.of("both", "whv", "it").contains(goal), "請選擇目標");
        check(whv != null && it != null && (whv.enabled || it.enabled), "至少啟用一條求職路線");
        whv.validate();
        it.validate();
        check(regions != null && regions.size() <= 30 && regions.stream().allMatch(
            r -> r != null && !r.isBlank() && r.length() <= 80), "目標地區格式錯誤");
        mode(regionMode);
        mode(rentMode);
        check(rentCents == null || rentCents > 0, "房租預算必須大於零");
        lengths(currentCity, visa, transport, english, exclude, notes);
    }

    private static void mode(String value) {
        check(value != null && Set.of("must", "prefer", "any").contains(value), "條件重要程度錯誤");
    }

    private static void lengths(String... values) {
        for (String v : values) check(v != null && v.length() <= 1200, "條件文字不可超過 1200 字");
    }

    static void check(boolean ok, String message) {
        if (!ok) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
