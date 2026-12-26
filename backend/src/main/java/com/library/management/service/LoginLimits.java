package com.library.management.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.library.management.exception.RateLimitException;
import java.time.Duration;
import java.time.Instant;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.sql.Timestamp;

@Service
public class LoginLimits {
    private final JdbcTemplate db;
    private final SecretKey key;
    private final int accountLimit;
    private final int ipLimit;
    private final int windowSeconds;

    public LoginLimits(JdbcTemplate db, SecretKey key,
                       @Value("${app.login.account-limit}") int accountLimit,
                       @Value("${app.login.ip-limit}") int ipLimit,
                       @Value("${app.login.window-seconds}") int windowSeconds) {
        if (accountLimit < 1 || ipLimit < 1 || windowSeconds < 1 || windowSeconds > 3600) {
            throw new IllegalArgumentException("Login limits must be positive and the window at most one hour");
        }
        this.db = db;
        this.key = key;
        this.accountLimit = accountLimit;
        this.ipLimit = ipLimit;
        this.windowSeconds = windowSeconds;
    }

    public record Slot(int bucket, Timestamp until) {}
    public record Attempt(Slot ip, Slot account) {}

    // Reserve before password verification so simultaneous requests cannot all pass the check.
    // Use the same lock order for reservation and release. Neither transaction spans BCrypt work.
    @Transactional
    public Attempt reserve(String address, String normalizedEmail) {
        Slot ip = reserveSlot(bucket("ip", address), ipLimit);
        Slot account = reserveSlot(65536 + bucket("account", normalizedEmail), accountLimit);
        return new Attempt(ip, account);
    }

    private int bucket(String type, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            byte[] digest = mac.doFinal(("login-limit:" + type + ":" + value).getBytes(StandardCharsets.UTF_8));
            return (Byte.toUnsignedInt(digest[0]) << 8) | Byte.toUnsignedInt(digest[1]);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot derive login limit bucket", ex);
        }
    }

    private Slot reserveSlot(int bucket, int maximum) {
        var expiry = db.query("""
            INSERT INTO login_limits (bucket, hits, until_at)
            VALUES (?, 1, statement_timestamp() + ? * interval '1 second')
            ON CONFLICT (bucket) DO UPDATE SET
                hits = CASE WHEN login_limits.until_at <= statement_timestamp() THEN 1 ELSE login_limits.hits + 1 END,
                until_at = CASE WHEN login_limits.until_at <= statement_timestamp() THEN excluded.until_at ELSE login_limits.until_at END
            WHERE login_limits.until_at <= statement_timestamp() OR login_limits.hits < ?
            RETURNING until_at
            """, (row, index) -> row.getTimestamp(1), bucket, windowSeconds, maximum);
        if (expiry.isEmpty()) {
            Timestamp until = db.queryForObject("SELECT until_at FROM login_limits WHERE bucket=?", Timestamp.class, bucket);
            throw new RateLimitException(Duration.between(Instant.now(), until.toInstant()).toSeconds() + 1);
        }
        return new Slot(bucket, expiry.getFirst());
    }

    @Transactional
    public void succeeded(Attempt attempt) {
        for (Slot slot : new Slot[]{attempt.ip(), attempt.account()}) {
            db.update("UPDATE login_limits SET hits = hits - 1 WHERE bucket = ? AND until_at = ?",
                slot.bucket(), slot.until());
        }
    }
}
