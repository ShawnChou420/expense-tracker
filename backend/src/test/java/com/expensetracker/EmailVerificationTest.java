package com.expensetracker;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.json.JsonMapper;

class EmailVerificationTest {
    @Test
    void codesAreSixDigits() {
        var seen = new HashSet<String>();
        for (int i = 0; i < 200; i++) {
            String code = EmailCodeService.newCode();
            assertTrue(code.matches("\\d{6}"), code);
            seen.add(code);
        }
        assertTrue(seen.size() > 150, "codes should be random");
    }

    @Test
    void hashDependsOnPurposeEmailAndCode() {
        String register = EmailCodeService.hash(EmailCodeService.Purpose.REGISTER, "a@example.com", "123456");
        assertEquals(64, register.length());
        assertNotEquals(register, EmailCodeService.hash(EmailCodeService.Purpose.RESET_PASSWORD, "a@example.com", "123456"));
        assertNotEquals(register, EmailCodeService.hash(EmailCodeService.Purpose.REGISTER, "b@example.com", "123456"));
        assertNotEquals(register, EmailCodeService.hash(EmailCodeService.Purpose.REGISTER, "a@example.com", "123457"));
    }

    @Test
    void mailIsDisabledWithoutSmtpHost() {
        var env = new MockEnvironment();
        var json = new JsonMapper();
        assertFalse(new MailService(env, json).enabled());
        // Retire the old mode that exposed full addresses and verification codes to logs.
        assertFalse(new MailService(env.withProperty("MAIL_MODE", "log"), json).enabled());
        env.withProperty("MAIL_MODE", "smtp").withProperty("SMTP_HOST", "127.0.0.1")
            .withProperty("MAIL_FROM", "sender@example.com");
        assertTrue(new MailService(env, json).enabled());
    }

    @Test
    void codeEmailContainsTheCode() {
        assertTrue(MailTemplate.code("zh-TW", true, "042917", false).html().contains("042917"));
    }
}
