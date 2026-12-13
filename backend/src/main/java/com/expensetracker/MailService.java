package com.expensetracker;

import jakarta.annotation.PreDestroy;
import jakarta.mail.internet.InternetAddress;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.ObjectMapper;

/** Explicit provider selection. Plaintext codes/links never go to application logs or a database queue. */
@Service
public class MailService {
    private static final Logger log = LoggerFactory.getLogger(MailService.class);
    private static final Set<String> LOOPBACK = Set.of("127.0.0.1", "localhost", "[::1]", "::1");
    private final JavaMailSenderImpl smtp;
    private final MailResend resend;
    private final MailLocalInbox local;
    private final String from;
    private final String origin;
    private final ThreadPoolExecutor queue = new ThreadPoolExecutor(1, 2, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(100), runnable -> {
            Thread thread = new Thread(runnable, "verification-mail");
            thread.setDaemon(true);
            return thread;
        });

    MailService(Environment env, ObjectMapper json) {
        String mode = env.getProperty("MAIL_MODE", "smtp").trim().toLowerCase(Locale.ROOT);
        String host = env.getProperty("SMTP_HOST", "").trim();
        String username = env.getProperty("SMTP_USERNAME", "").trim();
        String key = env.getProperty("RESEND_API_KEY", "").trim();
        String address = env.getProperty("MAIL_FROM", "").trim();
        this.from = address.isBlank() && mode.equals("smtp") ? username : address;
        this.origin = safeOrigin(env.getProperty("APP_BASE_URL", ""), mode.equals("local"));
        this.smtp = mode.equals("smtp") && !host.isBlank() && !from.isBlank()
            ? smtp(host, env.getProperty("SMTP_PORT", Integer.class, 587),
                username, env.getProperty("SMTP_PASSWORD", "")) : null;
        this.resend = mode.equals("resend") && !origin.isEmpty() && !from.isBlank() && !key.isBlank()
            ? new MailResend(key, from, json) : null;
        this.local = mode.equals("local") ? localInbox(env, json) : null;
        if (mode.equals("resend") && resend == null)
            log.warn("Resend disabled, check MAIL_FROM, RESEND_API_KEY and HTTPS APP_BASE_URL");
        if (mode.equals("log"))
            log.warn("MAIL_MODE=log is disabled. Use the loopback-only development inbox.");
    }

    static String safeOrigin(String source, boolean local) {
        try {
            URI uri = URI.create(source.trim());
            if (uri.getHost() == null || uri.getRawUserInfo() != null || uri.getRawFragment() != null
                || uri.getRawQuery() != null || !"".equals(uri.getRawPath()) && !"/".equals(uri.getRawPath())
                || uri.getPort() == 0 || uri.getPort() > 65535) return "";
            if (local != LOOPBACK.contains(uri.getHost().toLowerCase(Locale.ROOT))) return "";
            if (!"https".equals(uri.getScheme()) && !(local && "http".equals(uri.getScheme()))) return "";
            return uri.getScheme() + "://" + uri.getRawAuthority();
        } catch (IllegalArgumentException ignored) {
            return "";
        }
    }

    private MailLocalInbox localInbox(Environment env, ObjectMapper json) {
        String bind = env.getProperty("server.address", env.getProperty("SERVER_ADDRESS", ""));
        if (!LOOPBACK.contains(bind) || origin.isEmpty() || env.getProperty("RENDER", "").equalsIgnoreCase("true"))
            throw new IllegalStateException("Local mail requires a loopback server and loopback APP_BASE_URL");
        try {
            return new MailLocalInbox(env.getProperty("MAIL_LOCAL_DIR", ""), json);
        } catch (IOException | IllegalArgumentException failed) {
            throw new IllegalStateException("Invalid MAIL_LOCAL_DIR. Use a private temporary directory (0700).");
        }
    }

    private static JavaMailSenderImpl smtp(String host, int port, String username, String password) {
        JavaMailSenderImpl impl = new JavaMailSenderImpl();
        impl.setHost(host);
        impl.setPort(port);
        impl.setDefaultEncoding(StandardCharsets.UTF_8.name());
        var props = impl.getJavaMailProperties();
        if (!username.isBlank()) {
            impl.setUsername(username);
            impl.setPassword(password);
            props.put("mail.smtp.auth", "true");
        }
        boolean implicitTls = port == 465;
        boolean startTls = !implicitTls && !LOOPBACK.contains(host);
        props.put("mail.smtp.ssl.enable", String.valueOf(implicitTls));
        props.put("mail.smtp.ssl.checkserveridentity", "true");
        props.put("mail.smtp.starttls.enable", String.valueOf(startTls));
        props.put("mail.smtp.starttls.required", String.valueOf(startTls));
        props.put("mail.smtp.connectiontimeout", "10000");
        props.put("mail.smtp.timeout", "10000");
        props.put("mail.smtp.writetimeout", "10000");
        return impl;
    }

    boolean enabled() { return smtp != null || resend != null || local != null; }
    boolean registrationCodeRequired() { return smtp != null; }
    boolean linksEnabled() { return enabled() && !origin.isBlank(); }
    boolean loopbackMailpit() { return smtp != null && LOOPBACK.contains(smtp.getHost()) && smtp.getPort() == 1025; }
    String verificationUrl(String token) {
        if (!linksEnabled()) throw new IllegalStateException("Verification links disabled");
        return origin + "/verify-email#token=" + token;
    }

    private UUID deliver(UUID id, String to, MailTemplate.Message message) throws Exception {
        if (local != null) return local.send(id, to, message);
        if (resend != null) return resend.send(id, to, message);
        if (smtp == null) throw new IllegalStateException("Mail disabled");
        var mime = smtp.createMimeMessage();
        var helper = new MimeMessageHelper(mime, true, StandardCharsets.UTF_8.name());
        helper.setFrom(new InternetAddress(from, "Expense Tracker", StandardCharsets.UTF_8.name()));
        helper.setTo(new InternetAddress(to, true));
        helper.setSubject(message.subject());
        helper.setText(message.text(), message.html());
        smtp.send(mime);
        return id;
    }

    void notifyAfterCommit(String to, MailTemplate.Message mail) {
        if (enabled() && to != null && !to.isBlank())
            submit(UUID.randomUUID(), to, mail, () -> true, ignored -> {});
    }

    /** The callback receives null on failure. Commit first so a rolled-back request cannot send mail. */
    void submit(UUID id, String to, MailTemplate.Message message, BooleanSupplier current, Consumer<UUID> result) {
        Runnable task = () -> {
            UUID providerId = null;
            try {
                if (!current.getAsBoolean()) return;
                providerId = deliver(id, to, message);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            } catch (Exception failed) {
                log.warn("Email dispatch failed ({})", failed.getClass().getSimpleName());
            }
            try {
                result.accept(providerId);
            } catch (RuntimeException failed) {
                log.warn("Email delivery status unavailable ({})", failed.getClass().getSimpleName());
            }
        };
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            enqueue(task);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() { enqueue(task); }
        });
    }

    private void enqueue(Runnable task) {
        try {
            queue.execute(task);
        } catch (RejectedExecutionException full) {
            // Status falls back from QUEUED to FAILED after 90s. Never block the caller on a provider.
            log.warn("Email queue full");
        }
    }

    @Scheduled(fixedDelay = 900_000, initialDelay = 15_000)
    void purgeLocalMail() {
        if (local != null) {
            try { local.purge(); }
            catch (IOException failed) { log.warn("Check temporary mail directory permissions"); }
        }
    }

    @PreDestroy
    void stop() {
        queue.shutdown();
    }
}
