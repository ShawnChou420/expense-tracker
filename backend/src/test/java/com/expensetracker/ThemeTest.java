package com.expensetracker;

import static org.junit.jupiter.api.Assertions.*;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ThemeTest {
    private ThemeService.Change release(String chosen, List<String> ids, String disabled) {
        return new ThemeService.Change(1, chosen, ids.stream().map(id -> new ThemeService.Item(id, !id.equals(disabled))).toList());
    }

    @Test void allowsOnlyCompleteReleasesWithVisibleFallbackAndDefault() {
        var all = List.of("classic","minimal","passport","adventure","rpg");
        assertDoesNotThrow(() -> ThemeService.validate(release("passport", all, "adventure")));
        for (var change : List.of(release("classic", all, "classic"), release("rpg", all, "rpg"),
            release("new", all, ""), release("classic", all.subList(0,4), ""),
            release("classic", List.of("classic","minimal","minimal","adventure","rpg"), ""),
            release("classic", List.of("classic","minimal","external","adventure","rpg"), "")))
            assertThrows(ResponseStatusException.class, () -> ThemeService.validate(change));
    }

    @Test void restrictsLocationAndDates() {
        assertDoesNotThrow(() -> LifeController.validate(new LifeController.Profile("Australia/Perth", null)));
        assertThrows(ResponseStatusException.class, () -> LifeController.validate(new LifeController.Profile("GMT+3", null)));
        assertThrows(ResponseStatusException.class, () -> LifeController.validate(new LifeController.Profile("Australia/Sydney",
            new LifeController.Journey(LocalDate.of(2026,1,2), LocalDate.of(2026,1,1), "Griffith", List.of("travel")))));
    }
}
