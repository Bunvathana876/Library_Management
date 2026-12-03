package com.library.management;

import com.library.management.dto.LoginRequest;
import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import com.library.management.service.LoginLimits;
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

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.ArrayList;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"app.login.account-limit=2", "app.login.ip-limit=3", "app.login.window-seconds=30"})
@AutoConfigureMockMvc
class LoginLimitsIntegrationTest extends PostgresIntegrationTest {
    private static final String READER = "reader@login.test";
    private static final String PASSWORD = "OnlyForIsolatedTests!";
    private static final String IP = "192.0.2.1";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate db;
    @Autowired LoginLimits limits;

    @BeforeEach
    void prepare() {
        db.update("DELETE FROM login_limits");
        if (!users.existsByEmail(READER)) {
            users.save(new AppUser(READER, encoder.encode(PASSWORD), UserRole.MEMBER));
        }
    }

    private ResultActions login(String email, String password, String address) throws Exception {
        return mvc.perform(post("/api/auth/login")
            .with(req -> { req.setRemoteAddr(address); return req; })
            .contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsString(new LoginRequest(email, password))));
    }

    @Test
    void knownAndUnknownAccountsGetIdenticalLimitsAcrossAddresses() throws Exception {
        for (String email : new String[]{READER, "missing@login.test"}) {
            login(email, "incorrect", IP).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("Invalid email or password"));
            login(email.toUpperCase(java.util.Locale.ROOT), "incorrect", "192.0.2.2")
                .andExpect(status().isUnauthorized());
            login(email, PASSWORD, "192.0.2.3").andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.detail").value("Try again later"));
        }
    }

    @Test
    void oversizedPasswordsHaveGenericErrorsAndConsumeTheFailedLoginBudget() throws Exception {
        String oversized = "a".repeat(73);
        for (String email : new String[]{READER, "missing@login.test"}) {
            login(email, oversized, IP).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("Invalid email or password"));
            login(email, oversized, IP).andExpect(status().isUnauthorized());
            login(email, PASSWORD, IP).andExpect(status().isTooManyRequests());
            expireWindows();
        }
        login(READER, PASSWORD, IP).andExpect(status().isOk());
    }

    @Test
    void limitsAddressAcrossAccountsAndAdmitsOtherAddresses() throws Exception {
        for (int i = 0; i < 3; i++) {
            login("unknown" + i + "@login.test", "incorrect", IP).andExpect(status().isUnauthorized());
        }
        login(READER, PASSWORD, IP).andExpect(status().isTooManyRequests());
        login(READER, PASSWORD, "192.0.2.2").andExpect(status().isOk());
    }

    @Test
    void successesDoNotConsumeBudgetAndBlockedAttemptsDoNotExtendExpiry() throws Exception {
        login(READER, "incorrect", IP).andExpect(status().isUnauthorized());
        for (int i = 0; i < 4; i++) {
            login(READER, PASSWORD, IP).andExpect(status().isOk()).andExpect(jsonPath("$.accessToken").isNotEmpty());
        }
        login(READER, "incorrect", IP).andExpect(status().isUnauthorized());
        var before = db.queryForList("SELECT * FROM login_limits ORDER BY bucket");
        login(READER, PASSWORD, IP).andExpect(status().isTooManyRequests());
        assertEquals(before, db.queryForList("SELECT * FROM login_limits ORDER BY bucket"));
        expireWindows();
        login(READER, PASSWORD, IP).andExpect(status().isOk());
    }

    private void expireWindows() {
        db.update("UPDATE login_limits SET until_at = now() - interval '1 second'");
    }

    @Test
    void lateSuccessCannotRefundFailuresInTheNextWindow() {
        var old = limits.reserve(IP, READER);
        expireWindows();
        limits.reserve(IP, READER);
        limits.reserve(IP, READER);
        limits.succeeded(old);
        var blocked = assertThrows(ResponseStatusException.class, () -> limits.reserve(IP, READER));
        assertEquals(429, blocked.getStatusCode().value());
    }

    @Test
    void concurrentReservationsShareTheConfiguredAccountBudget() throws Exception {
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(6)) {
            var results = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < 6; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    try {
                        limits.reserve(IP, READER);
                        return true;
                    } catch (ResponseStatusException ex) {
                        assertEquals(429, ex.getStatusCode().value());
                        return false;
                    }
                }));
            }
            start.countDown();
            int admitted = 0;
            for (var result : results) if (result.get()) admitted++;
            assertEquals(2, admitted);
        }
    }
}
