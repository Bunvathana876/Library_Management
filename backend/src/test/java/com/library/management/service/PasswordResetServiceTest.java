package com.library.management.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

@ExtendWith(MockitoExtension.class)
class PasswordResetServiceTest {
    @Mock private JdbcTemplate db;
    @Mock private RegistrationMail mail;
    @Mock private PasswordEncoder encoder;
    @Mock private AppUserRepository users;

    private PasswordResetService service;

    @BeforeEach
    void setUp() {
        service = new PasswordResetService(db, mail, encoder, users);
    }

    @Test
    void requestChecksMailAvailabilityBeforeUserLookup() {
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Unavailable"))
                .when(mail)
                .ensureAvailable();

        ResponseStatusException ex =
                assertThrows(
                        ResponseStatusException.class, () -> service.request("unknown@example.test"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        verifyNoInteractions(users, db);
    }

    @Test
    void requestSilentlySkipsUnknownAndDisabledAccounts() {
        when(users.findByEmailForUpdate("missing@example.test")).thenReturn(Optional.empty());
        service.request("  Missing@Example.Test ");
        verify(mail, never()).sendPasswordReset(anyString(), anyString());

        AppUser disabled = new AppUser("disabled@example.test", "old-hash", UserRole.MEMBER);
        disabled.setEnabled(false);
        when(users.findByEmailForUpdate("disabled@example.test")).thenReturn(Optional.of(disabled));
        service.request("disabled@example.test");
        verify(mail, never()).sendPasswordReset(anyString(), anyString());
    }

    @Test
    void requestRespectsOneMinuteCooldownWithoutRotatingOrResending() {
        AppUser active = new AppUser("reader@example.test", "old-hash", UserRole.MEMBER);
        when(users.findByEmailForUpdate("reader@example.test")).thenReturn(Optional.of(active));
        when(db.queryForObject(contains("sent_at"), eq(Boolean.class), eq("reader@example.test")))
                .thenReturn(true);

        service.request("reader@example.test");

        verify(db, never()).update(contains("INSERT INTO password_reset_tokens"), any(), any());
        verify(mail, never()).sendPasswordReset(anyString(), anyString());
    }

    @Test
    void requestStoresSha256HashAndEmails43CharToken() {
        AppUser active = new AppUser("reader@example.test", "old-hash", UserRole.MEMBER);
        when(users.findByEmailForUpdate("reader@example.test")).thenReturn(Optional.of(active));
        when(db.queryForObject(contains("sent_at"), eq(Boolean.class), eq("reader@example.test")))
                .thenReturn(false);

        service.request("Reader@Example.Test");

        ArgumentCaptor<String> tokenCaptor = ArgumentCaptor.forClass(String.class);
        verify(mail).sendPasswordReset(eq("reader@example.test"), tokenCaptor.capture());
        String rawToken = tokenCaptor.getValue();
        assertTrue(rawToken.matches("[A-Za-z0-9_-]{43}"), "Expected 43-char Base64URL token");

        ArgumentCaptor<String> hashCaptor = ArgumentCaptor.forClass(String.class);
        verify(db)
                .update(
                        contains("INSERT INTO password_reset_tokens"),
                        eq("reader@example.test"),
                        hashCaptor.capture());
        assertEquals(RegistrationService.digest(rawToken), hashCaptor.getValue());
        assertNotEquals(rawToken, hashCaptor.getValue());
    }

    @Test
    void resetRejectsInvalidPasswordBeforeTouchingDatabase() {
        ResponseStatusException ex =
                assertThrows(
                        ResponseStatusException.class,
                        () -> service.reset("a".repeat(43), "too-short"));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verifyNoInteractions(db, users, encoder);
    }

    @Test
    void resetRejectsUnknownOrExpiredTokenWithGone() {
        String token = "b".repeat(43);
        String hash = RegistrationService.digest(token);
        when(db.queryForList(contains("SELECT email"), eq(String.class), eq(hash)))
                .thenReturn(List.of());

        ResponseStatusException missing =
                assertThrows(
                        ResponseStatusException.class,
                        () -> service.reset(token, "ValidResetPassword123!"));
        assertEquals(HttpStatus.GONE, missing.getStatusCode());

        when(db.queryForList(contains("SELECT email"), eq(String.class), eq(hash)))
                .thenReturn(List.of("reader@example.test"));
        when(db.update(contains("DELETE FROM password_reset_tokens"), eq(hash))).thenReturn(0);

        ResponseStatusException expired =
                assertThrows(
                        ResponseStatusException.class,
                        () -> service.reset(token, "ValidResetPassword123!"));
        assertEquals(HttpStatus.GONE, expired.getStatusCode());
        verifyNoInteractions(users, encoder);
    }

    @Test
    void resetNeverReenablesDisabledAccount() {
        String token = "c".repeat(43);
        String hash = RegistrationService.digest(token);
        AppUser disabled = new AppUser("disabled@example.test", "old-hash", UserRole.MEMBER);
        disabled.setEnabled(false);

        when(db.queryForList(contains("SELECT email"), eq(String.class), eq(hash)))
                .thenReturn(List.of("disabled@example.test"));
        when(db.update(contains("DELETE FROM password_reset_tokens"), eq(hash))).thenReturn(1);
        when(users.findByEmailForUpdate("disabled@example.test")).thenReturn(Optional.of(disabled));

        ResponseStatusException ex =
                assertThrows(
                        ResponseStatusException.class,
                        () -> service.reset(token, "ValidResetPassword123!"));
        assertEquals(HttpStatus.GONE, ex.getStatusCode());
        assertFalse(disabled.isEnabled());
        assertEquals("old-hash", disabled.getPasswordHash());
        verify(users, never()).save(any());
    }

    @Test
    void resetUpdatesPasswordAndRotatesTokenVersionForEnabledAccount() {
        String token = "d".repeat(43);
        String hash = RegistrationService.digest(token);
        AppUser active = new AppUser("reader@example.test", "old-hash", UserRole.MEMBER);
        String originalVersion = active.getTokenVersion();

        when(db.queryForList(contains("SELECT email"), eq(String.class), eq(hash)))
                .thenReturn(List.of("reader@example.test"));
        when(db.update(contains("DELETE FROM password_reset_tokens"), eq(hash))).thenReturn(1);
        when(users.findByEmailForUpdate("reader@example.test")).thenReturn(Optional.of(active));
        when(encoder.encode("NewStrongPassword123!")).thenReturn("encoded-new-hash");

        service.reset(token, "NewStrongPassword123!");

        assertTrue(active.isEnabled());
        assertEquals("encoded-new-hash", active.getPasswordHash());
        assertNotEquals(originalVersion, active.getTokenVersion());
        verify(users).save(active);
    }
}
