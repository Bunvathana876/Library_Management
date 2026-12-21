package com.library.management;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import com.library.management.service.PasswordResetService;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.ObjectMapper;

import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

@SpringBootTest(
        properties = {
            "app.password-reset.account-limit=3",
            "app.password-reset.ip-limit=6",
            "app.password-reset.reset-ip-limit=4",
            "app.password-reset.window-seconds=300"
        })
@AutoConfigureMockMvc
class PasswordResetLifecycleTest extends PostgresIntegrationTest {
    private static final String OLD_PASSWORD = "InitialReaderPassword123!";
    private static final String NEW_PASSWORD = "UpdatedReaderPassword456!";

    @Autowired PasswordResetService resetService;
    @Autowired TestRegistrationMail mail;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate sql;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @BeforeEach
    void clearLimits() {
        sql.update("DELETE FROM password_reset_limits");
    }

    private String uniqueEmail() {
        return UUID.randomUUID() + "@reset.test";
    }

    private AppUser createAccount(String email, boolean enabled) {
        AppUser user = new AppUser(email, encoder.encode(OLD_PASSWORD), UserRole.MEMBER);
        user.setEnabled(enabled);
        return users.save(user);
    }

    private ResultActions postJson(String path, Object payload, String remoteAddr) throws Exception {
        var req =
                post(path)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(payload));
        if (remoteAddr != null) {
            req.with(
                    http -> {
                        http.setRemoteAddr(remoteAddr);
                        return http;
                    });
        }
        return mvc.perform(req);
    }

    private List<Integer> simultaneous(Supplier<Integer> action) throws Exception {
        var start = new CyclicBarrier(2);
        Callable<Integer> task =
                () -> {
                    start.await(5, TimeUnit.SECONDS);
                    try {
                        return action.get();
                    } catch (ResponseStatusException ex) {
                        return ex.getStatusCode().value();
                    }
                };
        try (var executor = Executors.newFixedThreadPool(2)) {
            var left = executor.submit(task);
            var right = executor.submit(task);
            return List.of(left.get(10, TimeUnit.SECONDS), right.get(10, TimeUnit.SECONDS)).stream()
                    .sorted()
                    .toList();
        }
    }

    @Test
    void fullResetFlowUpdatesPasswordRevokesExistingTokensAndConsumesTokenOnce() throws Exception {
        String email = uniqueEmail();
        AppUser user = createAccount(email, true);
        String oldJwt = tokenFor(user);

        // Verify the existing JWT works before reset
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + oldJwt))
                .andExpect(status().isOk());

        // Request reset with mixed-case email (normalized case-insensitively)
        postJson("/api/auth/forgot-password", Map.of("email", email.toUpperCase(Locale.ROOT)), "198.51.100.1")
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));

        String rawToken = mail.resetToken(email);
        assertNotNull(rawToken);
        assertTrue(rawToken.matches("[A-Za-z0-9_-]{43}"));

        // Only SHA-256 hash is stored in password_reset_tokens
        String storedHash =
                sql.queryForObject(
                        "SELECT token_hash FROM password_reset_tokens WHERE email = ?",
                        String.class,
                        email);
        assertNotEquals(rawToken, storedHash);
        assertEquals(64, storedHash.length());

        // Second request within 1-minute cooldown keeps the original token
        postJson("/api/auth/forgot-password", Map.of("email", email), "198.51.100.1")
                .andExpect(status().isAccepted());
        assertEquals(rawToken, mail.resetToken(email));

        // Complete password reset
        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", rawToken, "password", NEW_PASSWORD),
                        "198.51.100.1")
                .andExpect(status().isNoContent());

        // Reusing the same token returns 410 Gone
        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", rawToken, "password", "AnotherValidPassword789!"),
                        "198.51.100.1")
                .andExpect(status().isGone());

        // Old JWT is immediately revoked because token_version rotated
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + oldJwt))
                .andExpect(status().isUnauthorized());

        // Old password rejected, new password succeeds
        postJson("/api/auth/login", Map.of("email", email, "password", OLD_PASSWORD), "198.51.100.1")
                .andExpect(status().isUnauthorized());
        postJson("/api/auth/login", Map.of("email", email, "password", NEW_PASSWORD), "198.51.100.1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    void unknownAndDisabledAccountsReturnAcceptedWithoutIssuingTokensAndDisabledAccountsCannotReset()
            throws Exception {
        String missing = uniqueEmail();
        postJson("/api/auth/forgot-password", Map.of("email", missing), "198.51.100.2")
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));
        assertNull(mail.resetToken(missing));
        assertEquals(
                0,
                sql.queryForObject(
                        "SELECT count(*) FROM password_reset_tokens WHERE email = ?",
                        Integer.class,
                        missing));

        String disabledEmail = uniqueEmail();
        createAccount(disabledEmail, false);
        postJson("/api/auth/forgot-password", Map.of("email", disabledEmail), "198.51.100.2")
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));
        assertNull(mail.resetToken(disabledEmail));
        assertEquals(
                0,
                sql.queryForObject(
                        "SELECT count(*) FROM password_reset_tokens WHERE email = ?",
                        Integer.class,
                        disabledEmail));

        // Even if a token was issued BEFORE an admin disabled the account, reset must reject it
        // and NEVER re-enable the account or change its password.
        String revokedMidFlight = uniqueEmail();
        AppUser target = createAccount(revokedMidFlight, true);
        String originalHash = target.getPasswordHash();
        resetService.request(revokedMidFlight);
        String issuedToken = mail.resetToken(revokedMidFlight);
        assertNotNull(issuedToken);

        target.setEnabled(false);
        users.save(target);

        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", issuedToken, "password", NEW_PASSWORD),
                        "198.51.100.2")
                .andExpect(status().isGone());

        AppUser reloaded = users.findByEmail(revokedMidFlight).orElseThrow();
        assertFalse(reloaded.isEnabled());
        assertEquals(originalHash, reloaded.getPasswordHash());
    }

    @Test
    void tokensRotateExpireValidatePasswordPolicyAndRejectConcurrentDoubleConsumption()
            throws Exception {
        String email = uniqueEmail();
        createAccount(email, true);
        resetService.request(email);
        String first = mail.resetToken(email);

        // Age sent_at past the 1-minute cooldown and request again -> rotates token
        sql.update(
                "UPDATE password_reset_tokens SET sent_at = now() - interval '2 minutes' WHERE email = ?",
                email);
        resetService.request(email);
        String second = mail.resetToken(email);
        assertNotEquals(first, second);

        // First token is invalidated by rotation
        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", first, "password", NEW_PASSWORD),
                        "198.51.100.3")
                .andExpect(status().isGone());

        // Short password fails validation before consuming the token
        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", second, "password", "short"),
                        "198.51.100.3")
                .andExpect(status().isBadRequest());

        // Expired token fails with 410 Gone
        sql.update(
                "UPDATE password_reset_tokens SET expires_at = now() - interval '1 second' WHERE email = ?",
                email);
        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", second, "password", NEW_PASSWORD),
                        "198.51.100.3")
                .andExpect(status().isGone());

        // Issue fresh token and verify only one concurrent caller can consume it
        resetService.request(email);
        String fresh = mail.resetToken(email);
        assertEquals(
                List.of(204, 410),
                simultaneous(
                        () -> {
                            resetService.reset(fresh, NEW_PASSWORD);
                            return 204;
                        }));
    }

    @Test
    void forgotAndResetEndpointsEnforceDurableRateLimitsAcrossKnownAndUnknownEmails()
            throws Exception {
        // Account limit = 3 (identical for known and unknown emails)
        String known = uniqueEmail();
        createAccount(known, true);
        String unknown = uniqueEmail();
        for (String candidate : List.of(known, unknown)) {
            for (int i = 0; i < 3; i++) {
                postJson(
                                "/api/auth/forgot-password",
                                Map.of("email", candidate),
                                "198.51.100." + (10 + i))
                        .andExpect(status().isAccepted());
            }
            postJson("/api/auth/forgot-password", Map.of("email", candidate), "198.51.100.99")
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.detail").value("Try again later"));
        }

        // IP limit = 6 on /forgot-password across distinct emails
        String ip = "198.51.100.50";
        for (int i = 0; i < 6; i++) {
            postJson("/api/auth/forgot-password", Map.of("email", uniqueEmail()), ip)
                    .andExpect(status().isAccepted());
        }
        postJson("/api/auth/forgot-password", Map.of("email", uniqueEmail()), ip)
                .andExpect(status().isTooManyRequests());

        // Reset IP limit = 4 on /reset-password (failed 410 attempts still consume durable limit!)
        String resetIp = "198.51.100.60";
        String fakeToken = "z".repeat(43);
        for (int i = 0; i < 4; i++) {
            postJson(
                            "/api/auth/reset-password",
                            Map.of("token", fakeToken, "password", NEW_PASSWORD),
                            resetIp)
                    .andExpect(status().isGone());
        }
        postJson(
                        "/api/auth/reset-password",
                        Map.of("token", fakeToken, "password", NEW_PASSWORD),
                        resetIp)
                .andExpect(status().isTooManyRequests());
    }
}
