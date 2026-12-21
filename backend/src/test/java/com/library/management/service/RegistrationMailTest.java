package com.library.management.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.web.server.ResponseStatusException;

class RegistrationMailTest {
    private final MockEnvironment environment = new MockEnvironment();

    @ParameterizedTest
    @ValueSource(strings = {"", "http://members.example.test/", "http://localhost:3000/",
            "https://sub.localhost./", "https://127.2.3.4/", "https://[::1]/",
            "https://user@members.example.test/", "https://members.example.test/?a",
            "https://members.example.test/#books",
            "https://members.example.test:0/", "https://members.example.test:70000/"})
    void rejectsUnsafeProductionUrls(String url) {
        environment.setActiveProfiles("production");
        assertThrows(IllegalArgumentException.class,
                () -> new RegistrationMail(null, url, "library@example.test", true, environment));
    }

    @Test
    void stagingCanDeliverALoopbackLink() {
        environment.setActiveProfiles("production", "staging");
        assertDoesNotThrow(() -> new RegistrationMail(null, "http://127.0.0.1:3100/",
                "staging@localhost", true, environment));
    }

    @Test
    void productionMailUsesConfiguredSenderAndMemberPath() {
        environment.setActiveProfiles("production");
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var sender = mock(JavaMailSender.class);
        when(provider.getIfAvailable()).thenReturn(sender);
        var mail = new RegistrationMail(provider, "https://members.example.test/reader/",
                "library@example.test", true, environment);
        mail.send("reader@example.test", "fixture");
        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(message.capture());
        assertEquals("library@example.test", message.getValue().getFrom());
        assertTrue(message.getValue().getText().contains("\nhttps://members.example.test/reader/#verify=fixture\n"));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "https://members.example.test:443/,https://members.example.test/#verify=fixture",
        "https://members.example.test:443/reader/,https://members.example.test/reader/#verify=fixture",
        "https://members.example.test:8443/,https://members.example.test:8443/#verify=fixture"
    })
    void stripsDefault443PortWhilePreservingCustomHttpsPort(String mapping) {
        String[] parts = mapping.split(",", 2);
        environment.setActiveProfiles("production");
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var sender = mock(JavaMailSender.class);
        when(provider.getIfAvailable()).thenReturn(sender);

        var mail = new RegistrationMail(provider, parts[0], "library@example.test", true, environment);
        mail.send("reader@example.test", "fixture");

        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(message.capture());
        String body = message.getValue().getText();
        assertTrue(body.contains("\n" + parts[1] + "\n"), body);
        assertFalse(body.contains(":443"), body);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "http://localhost:80/,http://localhost/#verify=fixture",
        "http://127.0.0.1:3100/,http://127.0.0.1:3100/#verify=fixture"
    })
    void stripsDefault80PortWhilePreservingCustomStagingLoopbackPort(String mapping) {
        String[] parts = mapping.split(",", 2);
        environment.setActiveProfiles("production", "staging");
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var sender = mock(JavaMailSender.class);
        when(provider.getIfAvailable()).thenReturn(sender);

        var mail = new RegistrationMail(provider, parts[0], "staging@localhost", true, environment);
        mail.send("reader@example.test", "fixture");

        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(message.capture());
        String body = message.getValue().getText();
        assertTrue(body.contains("\n" + parts[1] + "\n"), body);
    }

    @Test
    void missingOrFailingTransportReportsUnavailable() {
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var email = "reader@example.test";
        var mail =
                new RegistrationMail(
                        provider, "https://member.example.test/", "library@example.test", true, new MockEnvironment());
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

    @Test
    void passwordResetMailUsesNormalizedUrlWithoutDefault443Port() {
        environment.setActiveProfiles("production");
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var sender = mock(JavaMailSender.class);
        when(provider.getIfAvailable()).thenReturn(sender);

        var mail =
                new RegistrationMail(
                        provider,
                        "https://members.example.test:443/reader/",
                        "library@example.test",
                        true,
                        environment);
        mail.ensureAvailable();
        mail.sendPasswordReset("reader@example.test", "reset-fixture");

        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(message.capture());
        assertEquals("library@example.test", message.getValue().getFrom());
        assertEquals("Reset your Athenaeum password", message.getValue().getSubject());
        String body = message.getValue().getText();
        assertTrue(body.contains("\nhttps://members.example.test/reader/#reset=reset-fixture\n"), body);
        assertFalse(body.contains(":443"), body);
    }

    @Test
    void passwordResetMailReportsUnavailableWhenDisabledOrTransportFails() {
        @SuppressWarnings("unchecked")
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        var disabled =
                new RegistrationMail(
                        provider, "https://member.example.test/", "library@example.test", false, new MockEnvironment());
        assertEquals(
                503,
                assertThrows(ResponseStatusException.class, disabled::ensureAvailable)
                        .getStatusCode()
                        .value());
        assertEquals(
                503,
                assertThrows(
                                ResponseStatusException.class,
                                () -> disabled.sendPasswordReset("reader@example.test", "fixture"))
                        .getStatusCode()
                        .value());

        var sender = mock(JavaMailSender.class);
        when(provider.getIfAvailable()).thenReturn(sender);
        doThrow(new MailSendException("SMTP unavailable"))
                .when(sender)
                .send(any(SimpleMailMessage.class));
        var enabled =
                new RegistrationMail(
                        provider, "https://member.example.test/", "library@example.test", true, new MockEnvironment());
        assertEquals(
                503,
                assertThrows(
                                ResponseStatusException.class,
                                () -> enabled.sendPasswordReset("reader@example.test", "fixture"))
                        .getStatusCode()
                        .value());
    }
}
