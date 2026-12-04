package com.library.management.dto;


public record ResetPasswordRequest(
    @ValidNewPassword
    String newPassword
) {}
