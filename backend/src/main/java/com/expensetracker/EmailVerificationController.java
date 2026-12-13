package com.expensetracker;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/email-verifications")
public class EmailVerificationController {
    private final EmailVerificationService links;
    private final EmailWebhook webhook;
    private final EmailRateLimit rate;

    EmailVerificationController(EmailVerificationService links, EmailWebhook webhook, EmailRateLimit rate) {
        this.links = links;
        this.webhook = webhook;
        this.rate = rate;
    }

    record Request(String newEmail, String currentPassword, String locale) {
        @Override public String toString() { return "Request[redacted]"; }
    }
    record Confirmation(String token) {
        @Override public String toString() { return "Confirmation[redacted]"; }
    }

    @GetMapping("/status")
    EmailVerificationService.Status status(Authentication auth) {
        return links.status(LedgerController.owner(auth));
    }

    @PostMapping("/request")
    ResponseEntity<Map<String, Integer>> request(Authentication auth, @RequestBody Request body, HttpServletRequest request) {
        rate.send(request.getRemoteAddr());
        links.request(LedgerController.owner(auth), body.newEmail(), body.currentPassword(), body.locale());
        return ResponseEntity.accepted().body(Map.of("resendAfterSeconds", 60, "expiresInMinutes", 30));
    }

    @PostMapping("/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(Authentication auth) {
        links.cancel(LedgerController.owner(auth));
    }

    @PostMapping("/confirm")
    Map<String, Boolean> confirm(@RequestBody Confirmation body, HttpServletRequest request) {
        rate.check(request.getRemoteAddr());
        return Map.of("changed", links.confirm(body.token()));
    }

    @PostMapping("/webhook")
    @ResponseStatus(HttpStatus.OK)
    void webhook(@RequestHeader(value = "svix-id", required = false) String id,
                 @RequestHeader(value = "svix-timestamp", required = false) String timestamp,
                 @RequestHeader(value = "svix-signature", required = false) String signature,
                 @RequestBody byte[] raw) {
        webhook.receive(id, timestamp, signature, raw);
    }
}
