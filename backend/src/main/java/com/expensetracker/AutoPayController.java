package com.expensetracker;

import static com.expensetracker.LedgerController.owner;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Only POST /pair, /test and /events bypass the app-session filter. Each verifies its own credential. */
@RestController
@RequestMapping("/api/autopay")
class AutoPayController {
    private final AutoPayDevices devices;
    private final AutoPayEvents events;
    private final ActivityLog activity;

    AutoPayController(AutoPayDevices devices, AutoPayEvents events, ActivityLog activity) {
        this.devices = devices;
        this.events = events;
        this.activity = activity;
    }

    @GetMapping("/status")
    Map<String, Object> status(Authentication auth) {
        return devices.status(owner(auth));
    }

    @PostMapping("/installation-opened")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void opened(Authentication auth) {
        activity.success(owner(auth), "AUTOPAY_INSTALL_OPENED", Map.of());
    }

    @PostMapping("/pairing-codes")
    Map<String, Object> issue(Authentication auth, @RequestBody Map<String, Object> body) {
        return devices.requestCode(owner(auth), body);
    }

    @DeleteMapping("/pairing-codes/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(Authentication auth, @PathVariable UUID id) {
        devices.cancel(owner(auth), id);
    }

    @PostMapping("/pair")
    Map<String, Object> pair(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        return devices.pair(body, request.getRemoteAddr());
    }

    @PostMapping("/test")
    Map<String, Object> test(@RequestHeader(value = "Authorization", required = false) String credential,
                             @RequestBody(required = false) Map<String, Object> body, HttpServletRequest request) {
        return devices.test(credential, request.getRemoteAddr(), body);
    }

    @PostMapping("/events")
    AutoPayEvents.Receipt submit(@RequestHeader(value = "Authorization", required = false) String credential,
                                 @RequestBody Map<String, Object> body, HttpServletRequest request) {
        return events.submit(credential, request.getRemoteAddr(), body);
    }

    @PatchMapping("/devices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void setDirect(Authentication auth, @PathVariable UUID id, @RequestBody Map<String, Object> body) {
        devices.setDirect(owner(auth), id, body);
    }

    @DeleteMapping("/devices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(Authentication auth, @PathVariable UUID id) {
        devices.revoke(owner(auth), id);
    }

    @GetMapping("/inbox")
    Map<String, Object> inbox(Authentication auth, @RequestParam(defaultValue = "0") int offset,
                              @RequestParam(defaultValue = "false") boolean compact) {
        return events.inbox(owner(auth), offset, compact);
    }

    @PostMapping("/events/{id}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void confirm(Authentication auth, @PathVariable UUID id, @RequestBody Map<String, Object> body) {
        events.confirm(owner(auth), id, body);
    }

    @PostMapping("/events/{id}/dismiss")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void dismiss(Authentication auth, @PathVariable UUID id) {
        events.dismiss(owner(auth), id);
    }

    @PostMapping("/events/{id}/undo")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void undo(Authentication auth, @PathVariable UUID id) {
        events.undo(owner(auth), id);
    }
}
