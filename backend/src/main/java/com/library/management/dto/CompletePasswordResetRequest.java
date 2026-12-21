package com.library.management.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record CompletePasswordResetRequest(
    @NotBlank(message = "Reset token is required")
    @Pattern(regexp = "[A-Za-z0-9_-]{43}", message = "Reset token is invalid")
    String token,
    @ValidNewPassword
    String password
) {}
