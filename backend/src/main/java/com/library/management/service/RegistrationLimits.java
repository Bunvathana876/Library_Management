package com.library.management.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import com.library.management.exception.RateLimitException;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.time.Instant;
import java.sql.Timestamp;
import java.util.HexFormat;

@Service
public class RegistrationLimits {
    private final JdbcTemplate db;
    private final SecretKey key;

    public RegistrationLimits(JdbcTemplate db, SecretKey key) {
        this.db = db;
        this.key = key;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void check(String bucket, int maximum) {
        bucket = privateBucket(bucket);
        db.update("DELETE FROM registration_limits WHERE until_at < now()");
        int count =
                db.queryForObject(
                        """
INSERT INTO registration_limits VALUES (?, 1, now() + interval '15 minutes')
ON CONFLICT (bucket) DO UPDATE SET
  hits = CASE WHEN registration_limits.until_at <= now() THEN 1 ELSE registration_limits.hits + 1 END,
  until_at = CASE WHEN registration_limits.until_at <= now() THEN excluded.until_at ELSE registration_limits.until_at END
RETURNING hits
""",
                        Integer.class,
                        bucket);
        if (count > maximum) {
            Timestamp until = db.queryForObject("SELECT until_at FROM registration_limits WHERE bucket=?", Timestamp.class, bucket);
            throw new RateLimitException(Duration.between(Instant.now(), until.toInstant()).toSeconds() + 1);
        }
    }

    private String privateBucket(String bucket) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal(("registration-limit:" + bucket).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot derive registration limit bucket", ex);
        }
    }
}
