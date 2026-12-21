package com.library.management;

import com.library.management.controller.RegistrationController;
import com.library.management.dto.*;
import com.library.management.model.UserRole;
import com.library.management.util.PasswordPolicy;
import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import static org.junit.jupiter.api.Assertions.*;

class PasswordBoundaryTest {
    @Test
    void utf8BoundaryAcrossNewPasswordRequests() {
        var validator = Validation.buildDefaultValidatorFactory().getValidator();
        var encoder = new BCryptPasswordEncoder();
        for (String prefix : List.of("a", "ក", "é", "😀")) {
            for (int length : List.of(71, 72, 73)) {
                String password = "a".repeat(length - prefix.getBytes(StandardCharsets.UTF_8).length) + prefix;
                assertEquals(length, password.getBytes(StandardCharsets.UTF_8).length);
                assertEquals(length <= 72, PasswordPolicy.withinBcryptLimit(password));
                assertEquals(length <= 72, PasswordPolicy.validNewPassword(password));
                if (length <= 72) {
                    assertTrue(encoder.matches(password, encoder.encode(password)));
                }
                for (Object request : List.of(
                    new CreateAccountRequest("person@example.test", password, UserRole.MEMBER),
                    new ChangePasswordRequest("old password", password),
                    new ResetPasswordRequest(password),
                    new CompletePasswordResetRequest("x".repeat(43), password),
                    new RegistrationController.VerifyRequest("x".repeat(43), "Reader", password))) {
                    assertEquals(length == 73, validator.validate(request).stream()
                        .anyMatch(violation -> violation.getMessage().contains("UTF-8 bytes")),
                        request.getClass().getSimpleName() + " " + length);
                }
            }
        }
    }

    @Test
    void rejectsMissingShortAndBlankNewPasswordsButDoesNotApplyNewPolicyToLogin() {
        var validator = Validation.buildDefaultValidatorFactory().getValidator();
        for (String password : List.of("", "a".repeat(11), " ".repeat(12))) {
            assertFalse(PasswordPolicy.validNewPassword(password));
            assertFalse(validator.validate(new ResetPasswordRequest(password)).isEmpty());
        }
        assertFalse(PasswordPolicy.validNewPassword(null));
        assertTrue(validator.validate(new LoginRequest("person@example.test", "legacy-pass")).isEmpty());
    }
}
