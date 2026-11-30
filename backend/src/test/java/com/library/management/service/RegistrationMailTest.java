package com.library.management.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.web.server.ResponseStatusException;

class RegistrationMailTest {
    @Test
    void missingOrFailingTransportReportsUnavailable() {
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var email = "reader@example.test";
        var mail =
                new RegistrationMail(
                        provider, "https://member.example.test/", "library@example.test", true);
        assertEquals(
                503,
                assertThrows(ResponseStatusException.class, () -> mail.send(email, "fixture"))
                        .getStatusCode()
                        .value());
        var sender = mock(JavaMailSender.class);
        when(provider.getIfAvailable()).thenReturn(sender);
        doThrow(new MailSendException("SMTP unavailable"))
                .when(sender)
                .send(any(SimpleMailMessage.class));
        assertEquals(
                503,
                assertThrows(ResponseStatusException.class, () -> mail.send(email, "fixture"))
                        .getStatusCode()
                        .value());
    }
}
