package com.library.management;

import com.library.management.service.RegistrationMail;
import org.springframework.mock.env.MockEnvironment;

import java.util.concurrent.ConcurrentHashMap;

class TestRegistrationMail extends RegistrationMail {
    private final ConcurrentHashMap<String, String> messages = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> resetMessages = new ConcurrentHashMap<>();

    TestRegistrationMail() {
        super(null, "http://localhost/", "test@example.test", false, new MockEnvironment());
    }

    @Override
    public void ensureAvailable() {
        // Test mailbox captures outgoing tokens in memory.
    }

    @Override
    public void send(String email, String token) {
        messages.put(email, token);
    }

    @Override
    public void sendPasswordReset(String email, String token) {
        resetMessages.put(email, token);
    }

    String token(String email) {
        return messages.get(email);
    }

    String resetToken(String email) {
        return resetMessages.get(email);
    }

    void clearResetToken(String email) {
        resetMessages.remove(email);
    }
}
