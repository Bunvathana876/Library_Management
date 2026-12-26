package com.library.management.service;

import com.library.management.model.AppUser;
import com.library.management.repository.AppUserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;

@Service
public class RefreshSessionService {
    public static final Duration LIFETIME = Duration.ofDays(7);
    public record Issued(String token, AppUser account) {}

    private final JdbcTemplate db;
    private final AppUserRepository users;
    private final SecureRandom random = new SecureRandom();

    public RefreshSessionService(JdbcTemplate db, AppUserRepository users) {
        this.db = db;
        this.users = users;
    }

    @Transactional
    public Issued issue(long accountId) {
        AppUser account = users.findByIdForUpdate(accountId).orElseThrow(RefreshSessionService::invalid);
        if (!account.isEnabled()) throw invalid();
        db.update("DELETE FROM refresh_sessions WHERE expires_at <= now()");
        return create(account);
    }

    @Transactional
    public Issued rotate(String token) {
        if (token == null || !token.matches("[A-Za-z0-9_-]{43}")) throw invalid();
        var rows = db.query("""
            SELECT account_id, token_version FROM refresh_sessions
            WHERE token_hash=? AND expires_at>clock_timestamp() FOR UPDATE
            """, (row, n) -> new Object[]{row.getLong(1), row.getString(2)},
            RegistrationService.digest(token));
        if (rows.isEmpty()) throw invalid();
        long accountId = (long) rows.getFirst()[0];
        AppUser account = users.findByIdForUpdate(accountId).orElseThrow(RefreshSessionService::invalid);
        if (!account.isEnabled() || !account.getTokenVersion().equals(rows.getFirst()[1])) {
            db.update("DELETE FROM refresh_sessions WHERE token_hash=?", RegistrationService.digest(token));
            throw invalid();
        }
        db.update("DELETE FROM refresh_sessions WHERE token_hash=?", RegistrationService.digest(token));
        return create(account);
    }

    @Transactional
    public void revoke(String token) {
        if (token != null && token.matches("[A-Za-z0-9_-]{43}")) {
            db.update("DELETE FROM refresh_sessions WHERE token_hash=?", RegistrationService.digest(token));
        }
    }

    private Issued create(AppUser account) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.update("""
            INSERT INTO refresh_sessions(token_hash,account_id,token_version,expires_at)
            VALUES (?,?,?,now()+interval '7 days')
            """, RegistrationService.digest(token), account.getId(), account.getTokenVersion());
        return new Issued(token, account);
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Session expired. Sign in again.");
    }
}
