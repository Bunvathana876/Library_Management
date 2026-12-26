package com.library.management.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.List;

@Service
public class EmailOutbox {
    private static final Logger log = LoggerFactory.getLogger(EmailOutbox.class);
    private final JdbcTemplate db;
    private final TransactionTemplate transactions;
    private final ObjectProvider<JavaMailSender> sender;
    private final SecretKeySpec encryptionKey;
    private final SecureRandom random = new SecureRandom();

    public EmailOutbox(JdbcTemplate db, TransactionTemplate transactions,
            ObjectProvider<JavaMailSender> sender, SecretKey jwtKey) {
        this.db = db;
        this.transactions = transactions;
        this.sender = sender;
        try {
            byte[] domain = "athenaeum-email-outbox-v1".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            hash.update(domain);
            encryptionKey = new SecretKeySpec(hash.digest(jwtKey.getEncoded()), "AES");
        } catch (Exception ex) {
            throw new IllegalStateException("Cannot configure email outbox encryption", ex);
        }
    }

    public void enqueue(SimpleMailMessage message, Duration lifetime) {
        db.update("INSERT INTO email_outbox(payload,expires_at) VALUES (?,now() + ? * interval '1 second')",
                encrypt(message), lifetime.toSeconds());
    }

    @Scheduled(initialDelayString = "${app.email-outbox.initial-delay-ms:5000}",
            fixedDelayString = "${app.email-outbox.delay-ms:5000}")
    public void deliverPending() {
        record Delivery(long id, byte[] payload, int attempts) {}
        List<Delivery> batch = transactions.execute(status -> {
            db.update("DELETE FROM email_outbox WHERE expires_at <= now() OR sent_at < now() - interval '7 days'");
            return db.query("""
                UPDATE email_outbox SET attempts=attempts+1, lease_until=now()+interval '1 minute'
                WHERE id IN (
                    SELECT id FROM email_outbox
                    WHERE sent_at IS NULL AND next_attempt_at <= now()
                      AND (lease_until IS NULL OR lease_until <= now())
                      AND expires_at > now()
                    ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT 5
                ) RETURNING id,payload,attempts
                """, (row, n) -> new Delivery(row.getLong(1), row.getBytes(2), row.getInt(3)));
        });
        if (batch == null) return;
        for (Delivery item : batch) {
            try {
                JavaMailSender mail = sender.getIfAvailable();
                if (mail == null) throw new IllegalStateException("Mail sender unavailable");
                mail.send(decrypt(item.payload()));
                db.update("UPDATE email_outbox SET sent_at=now(), lease_until=NULL WHERE id=?", item.id());
            } catch (Exception ex) {
                long delay = Math.min(3600, 5L << Math.min(item.attempts() - 1, 9));
                db.update("UPDATE email_outbox SET next_attempt_at=now()+? * interval '1 second', lease_until=NULL WHERE id=?",
                        delay, item.id());
                log.warn("Email delivery attempt {} failed; retry scheduled: {}", item.attempts(), ex.getClass().getSimpleName());
            }
        }
    }

    private byte[] encrypt(SimpleMailMessage message) {
        try {
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            try (DataOutputStream output = new DataOutputStream(data)) {
                output.writeUTF(message.getFrom());
                output.writeUTF(message.getTo()[0]);
                output.writeUTF(message.getSubject());
                output.writeUTF(message.getText());
            }
            byte[] nonce = new byte[12];
            random.nextBytes(nonce);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey, new GCMParameterSpec(128, nonce));
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            result.write(nonce);
            result.write(cipher.doFinal(data.toByteArray()));
            return result.toByteArray();
        } catch (Exception ex) {
            throw new IllegalStateException("Cannot queue email", ex);
        }
    }

    private SimpleMailMessage decrypt(byte[] payload) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, encryptionKey,
                new GCMParameterSpec(128, java.util.Arrays.copyOf(payload, 12)));
        byte[] plain = cipher.doFinal(payload, 12, payload.length - 12);
        try (DataInputStream input = new DataInputStream(new ByteArrayInputStream(plain))) {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(input.readUTF());
            message.setTo(input.readUTF());
            message.setSubject(input.readUTF());
            message.setText(input.readUTF());
            return message;
        }
    }
}
