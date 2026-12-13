package com.expensetracker;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * Narrow, request-scoped proof checks. A device credential cannot become an app session.
 * Each exact POST also rechecks revocation, consumption and ownership inside its transaction.
 * Never copy request data into session state or request logs.
 */
final class ExchangeProofFilter extends OncePerRequestFilter {
    private static final String PAIR = "/api/autopay/pair";
    private static final String TEST = "/api/autopay/test";
    private static final String EVENT = "/api/autopay/events";
    private static final String CONFIRM = "/api/email-verifications/confirm";
    private static final String WEBHOOK = "/api/email-verifications/webhook";
    static final Set<String> PATHS = Set.of(PAIR, TEST, EVENT, CONFIRM, WEBHOOK);
    private static final String PROOF = ExchangeProofFilter.class.getName() + ".proof";
    private record Proof(String path) {}
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final EmailWebhook webhook;
    private final AutoPayThrottle throttle;
    private final boolean autoPayEnabled;

    ExchangeProofFilter(JdbcTemplate db, ObjectMapper json, EmailWebhook webhook,
                        AutoPayThrottle throttle, boolean autoPayEnabled) {
        this.db = db;
        this.json = json;
        this.webhook = webhook;
        this.throttle = throttle;
        this.autoPayEnabled = autoPayEnabled;
    }

    static AuthorizationDecision verified(RequestAuthorizationContext context) {
        var req = context.getRequest();
        return new AuthorizationDecision("POST".equals(req.getMethod())
            && req.getAttribute(PROOF) instanceof Proof proof && proof.path.equals(req.getServletPath()));
    }

    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"POST".equals(request.getMethod()) || !PATHS.contains(request.getServletPath());
    }

    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        String path = request.getServletPath();
        var forwarded = request;
        response.setHeader("Cache-Control", "no-store");
        try {
            String remote = request.getRemoteAddr();
            boolean payment = path.startsWith("/api/autopay/");
            if (payment && !autoPayEnabled) {
                reject(response, 503, "AUTOPAY_PAUSED");
                return;
            }
            throttle.limit("proof-" + path, remote, PAIR.equals(path) ? 10 : CONFIRM.equals(path) ? 30 : 180);
            boolean valid;
            if (TEST.equals(path) || EVENT.equals(path)) {
                String header = request.getHeader("Authorization");
                String raw = header != null && header.regionMatches(true, 0, "Bearer ", 0, 7) ? header.substring(7) : "";
                valid = AutoPayDevices.TOKEN.matcher(raw).matches() && known("""
                    SELECT EXISTS (SELECT 1 FROM autopay_device d JOIN user_info u ON u.seq = d.user_seq
                      WHERE d.token_hash = ? AND d.revoked_at IS NULL AND u.account_status = 'ACTIVE'
                      AND (d.tested_at IS NOT NULL OR d.paired_at > now() - interval '10 minutes'))
                    """, QuickEntryService.hash(raw));
            } else {
                int max = WEBHOOK.equals(path) ? 262144 : 1024;
                byte[] bytes = request.getInputStream().readNBytes(max + 1);
                if (bytes.length > max) {
                    reject(response, 413, "INVALID_LENGTH");
                    return;
                }
                if (WEBHOOK.equals(path)) {
                    valid = webhook.authentic(request.getHeader("svix-id"), request.getHeader("svix-timestamp"),
                        request.getHeader("svix-signature"), bytes);
                } else {
                    String raw = field(bytes, PAIR.equals(path) ? "code" : "token");
                    valid = PAIR.equals(path)
                        ? AutoPayDevices.CODE.matcher(raw).matches() && known("""
                            SELECT EXISTS (SELECT 1 FROM autopay_pairing p JOIN user_info u ON u.seq = p.user_seq
                              WHERE p.code_hash = ? AND p.used_at IS NULL AND p.cancelled_at IS NULL
                              AND p.expires_at > now() AND u.account_status = 'ACTIVE' AND u.email_verified_at IS NOT NULL)
                            """, QuickEntryService.hash(raw))
                        : raw.matches("[A-Za-z0-9_-]{43}") && known("""
                            SELECT EXISTS (SELECT 1 FROM email_verification_link l JOIN user_info u ON u.seq = l.user_seq
                              WHERE l.token_hash = ? AND u.account_status = 'ACTIVE')
                            """, AuthService.hash(raw));
                }
                forwarded = replay(request, bytes);
            }
            if (!valid) {
                if (PAIR.equals(path)) reject(response, 400, "AUTOPAY_INVALID_CODE");
                else if (CONFIRM.equals(path)) reject(response, 400, "INVALID_LINK");
                else reject(response, 401, payment ? "AUTOPAY_INVALID_DEVICE" : "INVALID_SIGNATURE");
                return;
            }
            forwarded.setAttribute(PROOF, new Proof(path));
        } catch (ResponseStatusException limited) {
            reject(response, limited.getStatusCode().value(), "TOO_MANY_REQUESTS");
            return;
        } catch (DataAccessException unavailable) {
            reject(response, 503, "TEMPORARILY_UNAVAILABLE");
            return;
        }
        try { chain.doFilter(forwarded, response); }
        finally { request.removeAttribute(PROOF); }
    }

    private String field(byte[] bytes, String name) {
        try {
            var node = json.readTree(bytes);
            return node != null && node.isObject() && node.size() == 1 ? node.path(name).asString("") : "";
        } catch (RuntimeException badBody) { return ""; }
    }

    private boolean known(String sql, String hash) {
        return Boolean.TRUE.equals(db.queryForObject(sql, Boolean.class, hash));
    }

    private void reject(HttpServletResponse response, int status, String code) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(json.writeValueAsString(Map.of("detail", code)));
    }

    private HttpServletRequest replay(HttpServletRequest request, byte[] body) {
        return new HttpServletRequestWrapper(request) {
            @Override public ServletInputStream getInputStream() {
                ByteArrayInputStream stream = new ByteArrayInputStream(body);
                return new ServletInputStream() {
                    @Override public int read() { return stream.read(); }
                    @Override public int read(byte[] b, int off, int len) { return stream.read(b, off, len); }
                    @Override public boolean isFinished() { return stream.available() == 0; }
                    @Override public boolean isReady() { return true; }
                    @Override public void setReadListener(ReadListener listener) { throw new UnsupportedOperationException(); }
                };
            }
        };
    }
}
