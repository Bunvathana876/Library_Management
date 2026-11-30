package com.library.management.service;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class RegistrationLimits {
    private final JdbcTemplate db;

    public RegistrationLimits(JdbcTemplate db) {
        this.db = db;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void check(String bucket, int maximum) {
        db.update("DELETE FROM registration_limits WHERE until_at < now()");
        int count =
                db.queryForObject(
                        """
INSERT INTO registration_limits VALUES (?, 1, now() + interval '15 minutes')
ON CONFLICT (bucket) DO UPDATE SET hits = registration_limits.hits + 1
RETURNING hits
""",
                        Integer.class,
                        bucket);
        if (count > maximum)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Try again later");
    }
}
