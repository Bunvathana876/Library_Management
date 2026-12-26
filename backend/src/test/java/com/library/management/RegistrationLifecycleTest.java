package com.library.management;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.library.management.model.*;
import com.library.management.repository.*;
import com.library.management.service.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.*;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.ObjectMapper;

import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

@SpringBootTest
@AutoConfigureMockMvc
class RegistrationLifecycleTest extends PostgresIntegrationTest {
    @Autowired RegistrationService registrations;
    @Autowired TestRegistrationMail mail;
    @Autowired AppUserRepository users;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate sql;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    static final String PASSWORD = "Unique reader password!";

    String email() {
        return UUID.randomUUID() + "@reader.test";
    }

    String issue(String email) {
        registrations.request(email, false);
        return mail.token(email);
    }

    String verify(String token) {
        return registrations.verify(token, "New reader", PASSWORD);
    }

    ResultActions postBody(String path, Object payload, String bearer) throws Exception {
        var request =
                post(path)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(payload));
        if (bearer != null) request.header("Authorization", "Bearer " + bearer);
        return mvc.perform(request);
    }

    List<Integer> simultaneous(Supplier<Integer> action) throws Exception {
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
    void duplicateRequestsDoNotReserveCredentialsOrOverwriteAnActiveAccount() throws Exception {
        String email = email();
        var form = Map.of("email", email);
        postBody("/api/auth/register", form, null)
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));
        String first = mail.token(email);
        postBody("/api/auth/register", form, null).andExpect(status().isAccepted());
        assertEquals(first, mail.token(email));
        assertFalse(users.existsByEmail(email));
        assertFalse(members.existsByEmail(email));
        assertThrows(
                org.springframework.security.authentication.BadCredentialsException.class,
                () ->
                        jwtService.createToken(
                                new UsernamePasswordAuthenticationToken(email, null, List.of())));
        postBody("/api/auth/login", Map.of("email", email, "password", PASSWORD), null)
                .andExpect(status().isUnauthorized());
        assertEquals("ACTIVE", verify(first));
        String hash = users.findByEmail(email).orElseThrow().getPasswordHash();
        assertEquals("SIGN_IN", verify(issue(email)));
        assertEquals(hash, users.findByEmail(email).orElseThrow().getPasswordHash());
        postBody("/api/auth/login", Map.of("email", email, "password", PASSWORD), null)
                .andExpect(status().isOk());
    }

    @Test
    void tokensExpireRotateAndCanOnlyBeConsumedOnce() throws Exception {
        String email = email(), first = issue(email);
        String stored =
                sql.queryForObject(
                        "SELECT token_hash FROM registration_tokens WHERE email=?",
                        String.class,
                        email);
        assertNotEquals(first, stored);
        assertEquals(64, stored.length());
        sql.update(
                "UPDATE registration_tokens SET sent_at=now()-interval '2 minutes' WHERE email=?",
                email);
        registrations.request(email, true);
        String replacement = mail.token(email);
        assertNotEquals(first, replacement);
        assertThrows(ResponseStatusException.class, () -> verify(first));
        sql.update("UPDATE registration_tokens SET expires_at=now() WHERE email=?", email);
        assertThrows(ResponseStatusException.class, () -> verify(replacement));
        assertThrows(ResponseStatusException.class, () -> verify("A".repeat(43)));
        String last = issue(email);
        assertEquals(
                List.of(200, 410),
                simultaneous(
                        () -> {
                            verify(last);
                            return 200;
                        }));
        assertThrows(ResponseStatusException.class, () -> verify(last));
    }

    @Test
    void staffCanRejectAnUnverifiedMembershipLinkWithoutCreatingAnAccount() throws Exception {
        String email = email();
        members.save(new Member("Existing reader", email));
        assertEquals("STAFF_APPROVAL", verify(issue(email)));
        UUID id = registrations.claims().stream().filter(claim -> claim.email().equals(email))
                .findFirst().orElseThrow().id();
        String path = "/api/membership-claims/" + id + "/reject";
        AppUser reader = users.save(new AppUser(email(), "unused", UserRole.MEMBER));
        AppUser staff = users.save(new AppUser(email(), "unused", UserRole.LIBRARIAN));
        postBody(path, Map.of(), tokenFor(reader)).andExpect(status().isForbidden());
        postBody(path, Map.of(), tokenFor(staff)).andExpect(status().isNoContent());
        assertFalse(users.existsByEmail(email));
        assertTrue(registrations.claims().stream().noneMatch(claim -> claim.id().equals(id)));
        postBody(path, Map.of(), tokenFor(staff)).andExpect(status().isGone());
    }

    @Test
    void historicalProfileWaitsForAuthorizedApprovalAndPreservesItsIdentity() throws Exception {
        String email = email();
        Member offline = members.save(new Member("Desk name", email));
        sql.update(
                "INSERT INTO notifications(recipient_email,recipient_member_id,type,title,message)"
                    + " VALUES(?,?,'ACCOUNT','Saved','Before registration')",
                email,
                offline.getId());
        long book =
                sql.queryForObject(
                        "INSERT INTO books(title,author,publication_year) VALUES('Existing"
                            + " history','Library',2000) RETURNING id",
                        Long.class);
        sql.update(
                "INSERT INTO holds(book_id,member_id,status) VALUES(?,?,'CANCELLED')",
                book,
                offline.getId());
        sql.update(
                "INSERT INTO"
                    + " loans(book_id,member_id,borrowed_on,due_on,returned_on,fine_amount,fine_status)"
                    + " VALUES(?,?,current_date-18,current_date-4,current_date,2,'PAID')",
                book,
                offline.getId());
        String token = issue(email);
        assertNull(members.findById(offline.getId()).orElseThrow().getAccount());
        assertEquals("STAFF_APPROVAL", verify(token));
        assertFalse(users.existsByEmail(email));
        postBody("/api/auth/login", Map.of("email", email, "password", PASSWORD), null)
                .andExpect(status().isUnauthorized());
        var id =
                registrations.claims().stream()
                        .filter(c -> c.email().equals(email))
                        .findFirst()
                        .orElseThrow()
                        .id();
        String path = "/api/membership-claims/" + id + "/approve";
        AppUser reader = users.save(new AppUser(email(), "unused", UserRole.MEMBER));
        var confirmed = Map.of("identityChecked", true);
        postBody(path, confirmed, null).andExpect(status().isUnauthorized());
        postBody(path, confirmed, tokenFor(reader)).andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/membership-claims")
                                .header("Authorization", "Bearer " + tokenFor(reader)))
                .andExpect(status().isForbidden());
        AppUser staff = users.save(new AppUser(email(), "unused", UserRole.LIBRARIAN));
        postBody(path, Map.of("identityChecked", false), tokenFor(staff))
                .andExpect(status().isBadRequest());
        String bearer = tokenFor(staff);
        assertEquals(
                List.of(204, 410),
                simultaneous(
                        () -> {
                            try {
                                return postBody(path, confirmed, bearer)
                                        .andReturn()
                                        .getResponse()
                                        .getStatus();
                            } catch (Exception ex) {
                                throw new IllegalStateException(ex);
                            }
                        }));
        var account = users.findByEmail(email).orElseThrow();
        var linked = members.findByAccountId(account.getId()).orElseThrow();
        assertEquals(offline.getId(), linked.getId());
        assertEquals("Desk name", linked.getFullName());
        assertEquals(
                1,
                sql.queryForObject(
                        "SELECT count(*) FROM holds WHERE member_id=? AND status='CANCELLED'",
                        Integer.class,
                        linked.getId()));
        assertEquals(
                1,
                sql.queryForObject(
                        "SELECT count(*) FROM loans WHERE member_id=? AND fine_status='PAID' AND"
                            + " fine_amount=2",
                        Integer.class,
                        linked.getId()));
        assertEquals(
                staff.getId(),
                sql.queryForObject(
                        "SELECT approved_by FROM registration_activations WHERE account_id=?",
                        Long.class,
                        account.getId()));
        mvc.perform(
                        get("/api/me/notifications")
                                .header("Authorization", "Bearer " + tokenFor(account)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].message").value("Before registration"));
    }

    @Test
    void concurrentRegistrationsShareOneChallengeAndOneProfile() throws Exception {
        String email = email();
        assertEquals(
                List.of(202, 202),
                simultaneous(
                        () -> {
                            registrations.request(email, false);
                            return 202;
                        }));
        assertFalse(users.existsByEmail(email));
        assertEquals(
                1,
                sql.queryForObject(
                        "SELECT count(*) FROM registration_tokens WHERE email=?",
                        Integer.class,
                        email));
        assertEquals("ACTIVE", verify(mail.token(email)));
        assertEquals(
                1,
                sql.queryForObject(
                        "SELECT count(*) FROM members WHERE email=?", Integer.class, email));
    }

    @Test
    void unlinkedNotificationHistoryIsNotAssignedToANewAccount() throws Exception {
        String email = email();
        sql.update(
                "INSERT INTO notifications(recipient_email,type,title,message)"
                    + " VALUES(?,'ACCOUNT','Archived','Old notice')",
                email);
        verify(issue(email));
        var account = users.findByEmail(email).orElseThrow();
        mvc.perform(
                        get("/api/me/notifications")
                                .header("Authorization", "Bearer " + tokenFor(account)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
    }

    @Test
    void sendAndVerificationEndpointsRespectDurableLimits() throws Exception {
        String email = email();
        for (int i = 0; i < 5; i++)
            postBody(
                            i % 2 == 0 ? "/api/auth/register" : "/api/auth/resend",
                            Map.of("email", email),
                            null)
                    .andExpect(status().isAccepted());
        postBody("/api/auth/resend", Map.of("email", email), null)
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));
        assertTrue(sql.queryForList("SELECT bucket FROM registration_limits", String.class)
                .stream().noneMatch(bucket -> bucket.contains(email) || bucket.contains("192.0.2.1")));
        // Fill the private verification bucket through the endpoint.
        for (int i = 0; i < 40; i++) {
            mvc.perform(post("/api/auth/verify")
                    .with(req -> { req.setRemoteAddr("192.0.2.1"); return req; })
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsString(Map.of(
                            "token", "a".repeat(43), "fullName", "Reader", "password", PASSWORD))))
                .andExpect(status().isGone());
        }
        mvc.perform(
                        post("/api/auth/verify")
                                .with(
                                        req -> {
                                            req.setRemoteAddr("192.0.2.1");
                                            return req;
                                        })
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        json.writeValueAsString(
                                                Map.of(
                                                        "token",
                                                        mail.token(email),
                                                        "fullName",
                                                        "Reader",
                                                        "password",
                                                        PASSWORD))))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));
    }
}
