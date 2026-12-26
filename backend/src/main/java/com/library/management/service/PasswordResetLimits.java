package com.library.management.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import com.library.management.exception.RateLimitException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;

@Service
public class PasswordResetLimits {
    private static final int ACCOUNT_OFFSET = 65536;
    private static final int RESET_IP_OFFSET = 131072;

    private final JdbcTemplate db;
    private final SecretKey key;
    private final int accountLimit;
    private final int ipLimit;
    private final int resetIpLimit;
    private final int windowSeconds;

    public PasswordResetLimits(
            JdbcTemplate db,
            SecretKey key,
            @Value("${app.password-reset.account-limit}") int accountLimit,
            @Value("${app.password-reset.ip-limit}") int ipLimit,
            @Value("${app.password-reset.reset-ip-limit}") int resetIpLimit,
            @Value("${app.password-reset.window-seconds}") int windowSeconds) {
        if (accountLimit < 1
                || ipLimit < 1
                || resetIpLimit < 1
                || windowSeconds < 1
                || windowSeconds > 3600) {
            throw new IllegalArgumentException(
                    "Password reset limits must be positive and the window at most one hour");
        }
        this.db = db;
        this.key = key;
        this.accountLimit = accountLimit;
        this.ipLimit = ipLimit;
        this.resetIpLimit = resetIpLimit;
        this.windowSeconds = windowSeconds;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void checkForgot(String address, String normalizedEmail) {
        reserveSlot(bucket("forgot-ip", address), ipLimit);
        reserveSlot(ACCOUNT_OFFSET + bucket("forgot-account", normalizedEmail), accountLimit);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void checkReset(String address) {
        reserveSlot(RESET_IP_OFFSET + bucket("reset-ip", address), resetIpLimit);
    }

    private int bucket(String type, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            byte[] digest =
                    mac.doFinal(
                            ("password-reset-limit:" + type + ":" + value)
                                    .getBytes(StandardCharsets.UTF_8));
            return (Byte.toUnsignedInt(digest[0]) << 8) | Byte.toUnsignedInt(digest[1]);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot derive password reset limit bucket", ex);
        }
    }

    private void reserveSlot(int bucket, int maximum) {
        var expiry =
                db.query(
                        """
            INSERT INTO password_reset_limits (bucket, hits, until_at)
            VALUES (?, 1, statement_timestamp() + ? * interval '1 second')
            ON CONFLICT (bucket) DO UPDATE SET
                hits = CASE WHEN password_reset_limits.until_at <= statement_timestamp() THEN 1 ELSE password_reset_limits.hits + 1 END,
                until_at = CASE WHEN password_reset_limits.until_at <= statement_timestamp() THEN excluded.until_at ELSE password_reset_limits.until_at END
            WHERE password_reset_limits.until_at <= statement_timestamp() OR password_reset_limits.hits < ?
            RETURNING until_at
            """,
                        (row, index) -> row.getTimestamp(1),
                        bucket,
                        windowSeconds,
                        maximum);
        if (expiry.isEmpty()) {
            Timestamp until = db.queryForObject("SELECT until_at FROM password_reset_limits WHERE bucket=?", Timestamp.class, bucket);
            throw new RateLimitException(Duration.between(Instant.now(), until.toInstant()).toSeconds() + 1);
        }
    }
}
