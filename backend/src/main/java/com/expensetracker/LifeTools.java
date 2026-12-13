package com.expensetracker;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Reported savings are snapshots. They are never incremented by forecasts, transfers or deposits. */
record LifeTools(List<Job> jobs, List<Category> categories, List<Balance> savings) {
    record Job(String id, String name, Integer rateCents, String startTime, String endTime, Integer breakMinutes) {}
    record Category(String id, String name, String group, String keyword) {}
    record Balance(LocalDate date, Long amountCents) {}
    private static final Set<String> GROUPS = Set.of("HOUSING", "FOOD", "TRANSPORT", "LIFE", "INSURANCE", "FINANCE", "OTHER");

    static LifeTools empty() { return new LifeTools(List.of(), List.of(), List.of()); }

    private static void require(boolean ok) {
        if (!ok) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_TOOLS");
    }

    private static boolean validName(String text) {
        return text != null && !text.isBlank() && text.length() <= 60 && text.codePoints().noneMatch(Character::isISOControl);
    }

    private static boolean time(String value) {
        return value != null && value.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]");
    }

    LifeTools validated() {
        require(jobs != null && jobs.size() <= 24 && categories != null && categories.size() <= 64
            && savings != null && savings.size() <= 2000);
        var ids = new HashSet<String>();
        for (Job job : jobs) {
            require(job != null && job.id != null && job.id.matches("[a-zA-Z0-9_-]{1,64}")
                && ids.add(job.id) && validName(job.name) && job.rateCents != null
                && job.rateCents >= 1 && job.rateCents <= 100000 && time(job.startTime)
                && time(job.endTime) && !job.startTime.equals(job.endTime)
                && job.breakMinutes != null && job.breakMinutes >= 0 && job.breakMinutes <= 240);
        }
        for (Category cat : categories) {
            require(cat != null && cat.id != null && cat.id.matches("custom-[a-zA-Z0-9_-]{1,64}")
                && ids.add(cat.id) && validName(cat.name) && cat.group != null && GROUPS.contains(cat.group)
                && (cat.keyword == null || cat.keyword.isEmpty() || validName(cat.keyword)));
        }
        var dates = new HashSet<LocalDate>();
        for (Balance snapshot : savings) {
            require(snapshot != null && snapshot.date != null && snapshot.date.getYear() >= 1900
                && snapshot.date.getYear() <= 9999 && dates.add(snapshot.date) && snapshot.amountCents != null
                && snapshot.amountCents >= -999_999_999L && snapshot.amountCents <= 999_999_999L);
        }
        return this;
    }
}
