package com.library.management;

import com.library.management.exception.BusinessRuleException;
import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import com.library.management.service.AccountService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = "spring.application.name=admin-removal-test")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class AdminRemovalIntegrationTest extends PostgresIntegrationTest {
    private static final String LAST_ADMIN = "At least one active administrator account must remain enabled";

    @Autowired AccountService accounts;
    @Autowired AppUserRepository users;
    @Autowired TransactionTemplate transactions;
    @Autowired JdbcTemplate jdbc;

    private AppUser account(String name, UserRole role) {
        return users.save(new AppUser(name + "@admin-removal.test", "unused-test-hash", role));
    }

    @Test
    void concurrentMutualDisablesLeaveOneAdminEnabled() throws Exception {
        var alice = account("alice", UserRole.ADMIN);
        var bob = account("bob", UserRole.ADMIN);

        try (var executor = Executors.newSingleThreadExecutor()) {
            var second = transactions.execute(tx -> {
                accounts.updateStatus(bob.getId(), false, alice.getEmail());
                users.flush();
                var attempt = executor.submit(() -> assertThrows(BusinessRuleException.class,
                    () -> accounts.updateStatus(alice.getId(), false, bob.getEmail())));

                // Keep Alice's transaction open until PostgreSQL shows Bob waiting for it.
                await().pollInSameThread().atMost(Duration.ofSeconds(10)).until(() ->
                    attempt.isDone() || jdbc.queryForObject("""
                        SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted
                            AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))
                        """, Boolean.class));
                return attempt;
            });
            assertEquals(LAST_ADMIN, second.get(10, TimeUnit.SECONDS).getMessage());
        }

        assertEquals(1, users.countByRoleAndEnabledTrue(UserRole.ADMIN));
        assertTrue(users.findById(alice.getId()).orElseThrow().isEnabled());
        assertFalse(users.findById(bob.getId()).orElseThrow().isEnabled());
    }

    @Test
    void normalAccountCanBeDisabledButLastAdminIsProtected() {
        var admin = account("admin", UserRole.ADMIN);
        var librarian = account("staff", UserRole.LIBRARIAN);
        accounts.updateStatus(librarian.getId(), false, admin.getEmail());
        assertFalse(users.findById(librarian.getId()).orElseThrow().isEnabled());

        var rejected = assertThrows(BusinessRuleException.class,
            () -> accounts.updateStatus(admin.getId(), false, "other@admin-removal.test"));
        assertEquals(LAST_ADMIN, rejected.getMessage());
        assertTrue(users.findById(admin.getId()).orElseThrow().isEnabled());
    }
}
