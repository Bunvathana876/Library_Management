package com.library.management.service;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class RegistrationMail {
    private final ObjectProvider<JavaMailSender> sender;
    private final String applicationUrl;
    private final String from;
    private final boolean enabled;

    public RegistrationMail(
            ObjectProvider<JavaMailSender> sender,
            @Value("${app.registration.member-url:http://localhost:3000/}") String url,
            @Value("${app.notifications.email.from}") String from,
            @Value("${app.notifications.email.enabled:false}") boolean enabled) {
        this.sender = sender;
        var uri = java.net.URI.create(url);
        boolean local = "localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost());
        if (uri.getHost() == null
                || uri.getFragment() != null
                || uri.getQuery() != null
                || uri.getUserInfo() != null
                || !("https".equals(uri.getScheme()) || (local && "http".equals(uri.getScheme()))))
            throw new IllegalArgumentException(
                    "Configure an HTTPS member URL or a loopback HTTP URL");
        this.applicationUrl = uri.toASCIIString();
        this.from = from;
        this.enabled = enabled;
    }

    public void send(String email, String token) {
        JavaMailSender mail = sender.getIfAvailable();
        if (!enabled || mail == null) throw unavailable();
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject("Verify your Athenaeum email");
        message.setText(
                "To set your reader password, open this link within 30 minutes:\n"
                        + applicationUrl
                        + "#verify="
                        + token
                        + "\nIf you did not request membership, ignore this email.");
        try {
            mail.send(message);
        } catch (MailException ex) {
            throw unavailable();
        }
    }

    private ResponseStatusException unavailable() {
        return new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Verification email is unavailable. Try again later.");
    }
}
