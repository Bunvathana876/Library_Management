package com.library.management;

import com.library.management.service.EmailOutbox;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.nio.charset.StandardCharsets;
import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.times;

@SpringBootTest(properties = "app.email-outbox.initial-delay-ms=3600000")
class EmailOutboxIntegrationTest extends PostgresIntegrationTest {
    @Autowired EmailOutbox outbox;
    @Autowired JdbcTemplate db;
    @MockitoBean JavaMailSender mail;

    @BeforeEach
    void clearQueue() {
        db.update("DELETE FROM email_outbox");
    }

    private SimpleMailMessage message() {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom("library@example.test");
        message.setTo("reader@example.test");
        message.setSubject("Verify your email");
        message.setText("secret-link-token");
        return message;
    }

    @Test
    void storesEncryptedMailAndDeliversAfterCommit() {
        outbox.enqueue(message(), Duration.ofMinutes(30));

        byte[] payload = db.queryForObject(
                "SELECT payload FROM email_outbox ORDER BY id DESC LIMIT 1", byte[].class);
        assertNotNull(payload);
        assertFalse(new String(payload, StandardCharsets.ISO_8859_1).contains("secret-link-token"));
        outbox.deliverPending();
        verify(mail).send(any(SimpleMailMessage.class));
        Integer sent = db.queryForObject("SELECT count(*) FROM email_outbox WHERE sent_at IS NOT NULL", Integer.class);
        assertTrue(sent > 0);
    }

    @Test
    void retriesTemporaryMailFailureWithoutLosingTheMessage() {
        outbox.enqueue(message(), Duration.ofMinutes(30));
        doThrow(new org.springframework.mail.MailSendException("offline"))
                .doNothing().when(mail).send(any(SimpleMailMessage.class));
        outbox.deliverPending();
        Integer attempts = db.queryForObject("SELECT attempts FROM email_outbox", Integer.class);
        assertEquals(1, attempts);
        db.update("UPDATE email_outbox SET next_attempt_at=now()-interval '1 second'");
        outbox.deliverPending();
        verify(mail, times(2)).send(any(SimpleMailMessage.class));
        assertNotNull(db.queryForObject("SELECT sent_at FROM email_outbox", java.sql.Timestamp.class));
    }
}
