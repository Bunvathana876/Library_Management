package com.library.management;

import com.library.management.service.RegistrationMail;
import org.springframework.mock.env.MockEnvironment;

import java.util.concurrent.ConcurrentHashMap;

class TestRegistrationMail extends RegistrationMail {
    private final ConcurrentHashMap<String, String> messages = new ConcurrentHashMap<>();

    TestRegistrationMail() {
        super(null, "http://localhost/", "test@example.test", false, new MockEnvironment());
    }

    @Override
    public void send(String email, String token) {
        messages.put(email, token);
    }

    String token(String email) {
        return messages.get(email);
    }
}
