package com.library.management.util;

import java.nio.charset.StandardCharsets;

public final class PasswordPolicy {
    public static final String MESSAGE = "Password must be at least 12 characters and at most 72 UTF-8 bytes";

    private PasswordPolicy() {}

    public static boolean withinBcryptLimit(String password) {
        return password != null && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    public static boolean validNewPassword(String password) {
        return password != null && !password.isBlank()
                && password.length() >= 12 && withinBcryptLimit(password);
    }
}
