package com.library.management.service;

import com.library.management.model.AppUser;
import com.library.management.repository.AppUserRepository;
import com.library.management.util.PasswordPolicy;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;

@Service
public class PasswordResetService {
    private final JdbcTemplate db;
    private final RegistrationMail mail;
    private final PasswordEncoder encoder;
    private final AppUserRepository users;
    private final SecureRandom random = new SecureRandom();

    public PasswordResetService(
            JdbcTemplate db,
            RegistrationMail mail,
            PasswordEncoder encoder,
            AppUserRepository users) {
        this.db = db;
        this.mail = mail;
        this.encoder = encoder;
        this.users = users;
    }

    private void lock(String email) {
        db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?,1))", email);
    }

    @Transactional
    public void request(String rawEmail) {
        String email = rawEmail.trim().toLowerCase(Locale.ROOT);
        // Check transport availability before account lookup so missing SMTP cannot reveal accounts.
        mail.ensureAvailable();
        lock(email);
        db.update("DELETE FROM password_reset_tokens WHERE expires_at <= now()");
        var account = users.findByEmailForUpdate(email);
        if (account.isEmpty() || !account.get().isEnabled()) {
            return;
        }
        Boolean recentlySent =
                db.queryForObject(
                        """
                        SELECT EXISTS(
                            SELECT 1 FROM password_reset_tokens
                            WHERE email = ? AND expires_at > now() AND sent_at > now() - interval '1 minute'
                        )
                        """,
                        Boolean.class,
                        email);
        if (Boolean.TRUE.equals(recentlySent)) {
            return;
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.update(
                """
                INSERT INTO password_reset_tokens(email, token_hash, sent_at, expires_at)
                VALUES (?, ?, now(), now() + interval '30 minutes')
                ON CONFLICT (email) DO UPDATE SET
                    token_hash = excluded.token_hash,
                    sent_at = excluded.sent_at,
                    expires_at = excluded.expires_at
                """,
                email,
                RegistrationService.digest(token));
        mail.sendPasswordReset(email, token);
    }

    @Transactional
    public void reset(String token, String newPassword) {
        if (!PasswordPolicy.validNewPassword(newPassword)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, PasswordPolicy.MESSAGE);
        }
        String hash = RegistrationService.digest(token);
        String email =
                db
                        .queryForList(
                                "SELECT email FROM password_reset_tokens WHERE token_hash = ?",
                                String.class,
                                hash)
                        .stream()
                        .findFirst()
                        .orElseThrow(PasswordResetService::invalid);
        lock(email);
        if (db.update(
                        "DELETE FROM password_reset_tokens WHERE token_hash = ? AND expires_at >"
                            + " clock_timestamp()",
                        hash)
                != 1) {
            throw invalid();
        }
        AppUser user = users.findByEmailForUpdate(email).orElseThrow(PasswordResetService::invalid);
        // Never re-enable a disabled account during self-service password reset.
        if (!user.isEnabled()) {
            throw invalid();
        }
        user.setPasswordHash(encoder.encode(newPassword));
        users.save(user);
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(
                HttpStatus.GONE, "Password reset request is invalid or expired");
    }
}
