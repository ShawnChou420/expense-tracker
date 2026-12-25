package com.expensetracker;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Only deliberate, user-facing errors are returned to the client. */
final class GoogleAuthError extends ResponseStatusException {
    private final String code;
    private final String maskedEmail;

    GoogleAuthError(HttpStatus status, String code, String detail) {
        this(status, code, detail, null);
    }

    GoogleAuthError(HttpStatus status, String code, String detail, String maskedEmail) {
        super(status, detail);
        this.code = code;
        this.maskedEmail = maskedEmail;
    }

    String code() { return code; }

    Map<String, String> body() {
        return maskedEmail == null ? Map.of("detail", getReason(), "code", code)
            : Map.of("detail", getReason(), "code", code, "googleEmail", maskedEmail);
    }
}
