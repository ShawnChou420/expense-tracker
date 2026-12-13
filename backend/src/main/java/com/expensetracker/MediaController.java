package com.expensetracker;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Member-only metadata and short-lived capabilities. Binary requests go directly to the private store. */
@RestController
@RequestMapping("/api")
class MediaController {
    private final MediaService media;

    MediaController(MediaService media) {
        this.media = media;
    }

    @GetMapping("/diaries/{date}/media")
    MediaService.Album day(Authentication auth, @PathVariable String date) {
        LocalDate day = LocalDay.parse(date, "date");
        return media.list(LedgerController.owner(auth), day, day.plusDays(1), false);
    }

    @GetMapping("/media")
    MediaService.Album month(Authentication auth, @RequestParam String month) {
        LocalDate start = LocalDay.parse(month + "-01", "month");
        return media.list(LedgerController.owner(auth), start, start.plusMonths(1), true);
    }

    @PostMapping("/diaries/{date}/media")
    MediaService.Reservation reserve(Authentication auth, @PathVariable String date, @RequestBody MediaService.Upload file) {
        return media.reserve(LedgerController.owner(auth), LocalDay.parse(date, "date"), file);
    }

    @PostMapping("/media/{id}/complete")
    MediaService.Status complete(Authentication auth, @PathVariable UUID id) {
        return media.complete(LedgerController.owner(auth), id);
    }

    @GetMapping("/media/{id}/url")
    MediaService.Link url(Authentication auth, @PathVariable UUID id,
                          @RequestParam(defaultValue = "view") String variant) {
        MediaStorage.Variant target;
        try {
            target = MediaStorage.Variant.valueOf(variant);
        } catch (IllegalArgumentException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "MEDIA_TYPE");
        }
        return media.link(LedgerController.owner(auth), id, target);
    }

    record Order(List<UUID> ids) {}

    @PutMapping("/diaries/{date}/media/order")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void order(Authentication auth, @PathVariable String date, @RequestBody Order order) {
        media.order(LedgerController.owner(auth), LocalDay.parse(date, "date"), order == null ? null : order.ids);
    }

    @DeleteMapping("/media/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(Authentication auth, @PathVariable UUID id) {
        media.remove(LedgerController.owner(auth), id);
    }
}
