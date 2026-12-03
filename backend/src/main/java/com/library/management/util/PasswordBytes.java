package com.library.management.util;

import java.nio.charset.StandardCharsets;

public final class PasswordBytes {
    private PasswordBytes() {}

    public static boolean withinBcryptLimit(String password) {
        return password == null || password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }
}
