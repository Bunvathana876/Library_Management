package com.library.management;

import com.library.management.model.*;
import com.library.management.repository.AppUserRepository;
import com.library.management.service.*;
import com.library.management.dto.ChangePasswordRequest;
import com.library.management.dto.LoginRequest;
import com.library.management.dto.UpdateMemberRequest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import tools.jackson.databind.ObjectMapper;
import com.library.management.controller.AuthController;
import org.springframework.security.authentication.AuthenticationManager;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class TokenRevocationIntegrationTest extends PostgresIntegrationTest {
    @Autowired AppUserRepository users;
    @Autowired AccountService accounts;
    @Autowired PasswordEncoder encoder;
    @Autowired MockMvc mvc;

    @Autowired MemberService members;
    @Autowired ObjectMapper json;
    @Autowired AuthController login;
    @Autowired LoginLimits limits;
    private final MockHttpServletRequest http = new MockHttpServletRequest();
    @Autowired AuthenticationManager authenticationManager;

    private AppUser user(String prefix) {
        return users.save(new AppUser(prefix + "@revocation.test", encoder.encode("OriginalPassword123!"), UserRole.LIBRARIAN));
    }
    private void accepted(String token) throws Exception {
        mvc.perform(get("/api/members").header("Authorization", "Bearer " + token)).andExpect(status().isOk());
    }
    private void rejected(String token) throws Exception {
        mvc.perform(get("/api/members").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
    }
    @Test
    void disabledThenReenabledAccountCannotReuseOldToken() throws Exception {
        AppUser user = user("disabled"); String old = tokenFor(user); accepted(old);
        accounts.updateStatus(user.getId(), false, "admin@test.local"); rejected(old);
        accounts.updateStatus(user.getId(), true, "admin@test.local"); rejected(old);
        accepted(tokenFor(users.findById(user.getId()).orElseThrow()));
    }
    @Test
    void roleChangeImmediatelyRevokesStaffPermissions() throws Exception {
        AppUser user = user("role"); String old = tokenFor(user); accepted(old);
        accounts.updateRole(user.getId(), UserRole.MEMBER, "admin@test.local"); rejected(old);
        mvc.perform(get("/api/members").header("Authorization", "Bearer " + tokenFor(users.findById(user.getId()).orElseThrow())))
            .andExpect(status().isForbidden());
    }
    @Test
    void passwordResetAndOwnChangeRevokeExistingSessions() throws Exception {
        AppUser user = user("password"); String old = tokenFor(user); accepted(old);
        accounts.resetPassword(user.getId(), "ResetPassword123!"); rejected(old);
        String reset = tokenFor(users.findById(user.getId()).orElseThrow()); accepted(reset);
        accounts.changeOwnPassword(user.getEmail(), new ChangePasswordRequest("ResetPassword123!", "ChangedPassword123!"));
        rejected(reset);
        accepted(tokenFor(users.findById(user.getId()).orElseThrow()));
    }

    @Test
    void emailReassignmentRejectsOriginalTokenEvenWithSameRoleAndVersion() throws Exception {
        String email = "reassigned@revocation.test";
        String hash = encoder.encode("OriginalPassword123!");
        AppUser original = users.save(new AppUser(email, hash, UserRole.MEMBER));
        Member profile = members.ensureMemberForEmail(email, "Original reader");
        String token = login.login(new LoginRequest(email, "OriginalPassword123!"), http).accessToken();
        members.updateMember(profile.getId(),
            new UpdateMemberRequest("Original reader", "renamed@revocation.test", null, null));

        AppUser replacement = users.save(new AppUser(email, hash, UserRole.MEMBER));
        assertNotEquals(original.getId(), replacement.getId());
        assertEquals(original.getTokenVersion(), replacement.getTokenVersion());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void normalLoginReturnsBearerTokenWithCurrentRoles() throws Exception {
        AppUser user = user("normal");
        String response = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(new LoginRequest(user.getEmail(), "OriginalPassword123!"))))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.tokenType").value("Bearer"))
            .andExpect(jsonPath("$.expiresInSeconds").isNumber())
            .andReturn().getResponse().getContentAsString();
        String token = json.readTree(response).get("accessToken").asString();
        accepted(token);
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.email").value(user.getEmail()))
            .andExpect(jsonPath("$.roles[0]").value("LIBRARIAN"));
    }

    @Test
    void resetDuringLoginInvalidatesTokenIssuedAfterPasswordVerification() throws Exception {
        AppUser user = user("overlap");
        var verified = new CountDownLatch(1);
        var resetFinished = new CountDownLatch(1);
        var overlappingLogin = new AuthController(credentials -> {
            var snapshot = authenticationManager.authenticate(credentials);
            verified.countDown();
            try {
                assertTrue(resetFinished.await(10, TimeUnit.SECONDS));
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new AssertionError(ex);
            }
            return snapshot;
        }, jwtService, accounts, limits, null, null);

        try (var executor = Executors.newSingleThreadExecutor()) {
            var pending = executor.submit(() -> overlappingLogin.login(
                new LoginRequest(user.getEmail(), "OriginalPassword123!"), http));
            try {
                assertTrue(verified.await(10, TimeUnit.SECONDS));
                accounts.resetPassword(user.getId(), "ResetPassword123!");
            } finally {
                resetFinished.countDown();
            }
            rejected(pending.get(10, TimeUnit.SECONDS).accessToken());
        }
        accepted(login.login(new LoginRequest(user.getEmail(), "ResetPassword123!"), http).accessToken());
    }
}
