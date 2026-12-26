package com.library.management.service;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.time.Duration;

@Service
public class RegistrationMail {
    private final ObjectProvider<JavaMailSender> sender;
    private final String applicationUrl;
    private final String from;
    private final boolean enabled;
    private final EmailOutbox outbox;

    public RegistrationMail(
            ObjectProvider<JavaMailSender> sender,
            @Value("${app.registration.member-url}") String url,
            @Value("${app.notifications.email.from}") String from,
            @Value("${app.notifications.email.enabled:false}") boolean enabled,
            Environment environment) {
        this(sender, url, from, enabled, environment, null);
    }

    @Autowired
    public RegistrationMail(ObjectProvider<JavaMailSender> sender,
            @Value("${app.registration.member-url}") String url,
            @Value("${app.notifications.email.from}") String from,
            @Value("${app.notifications.email.enabled:false}") boolean enabled,
            Environment environment, EmailOutbox outbox) {
        this.sender = sender;
        this.outbox = outbox;
        var uri = java.net.URI.create(url);
        boolean local = "localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost());
        boolean production = environment.matchesProfiles("production & !staging");
        if (production && !hasPublicHostname(uri.getHost()))
            throw new IllegalArgumentException("LIBRARY_MEMBER_APP_URL requires a public HTTPS hostname");
        int port = uri.getPort();
        if (uri.getHost() == null
                || uri.getFragment() != null
                || uri.getQuery() != null
                || uri.getUserInfo() != null
                || (port != -1 && (port < 1 || port > 65535))
                || !("https".equals(uri.getScheme()) || (local && "http".equals(uri.getScheme()))))
            throw new IllegalArgumentException(
                    "Configure an HTTPS member URL or a loopback HTTP URL");
        this.applicationUrl = normalizeApplicationUrl(uri);
        this.from = from;
        this.enabled = enabled;
    }

    private static String normalizeApplicationUrl(java.net.URI uri) {
        int port = uri.getPort();
        boolean defaultPort =
                ("https".equals(uri.getScheme()) && port == 443)
                        || ("http".equals(uri.getScheme()) && port == 80);
        try {
            return new java.net.URI(
                            uri.getScheme(),
                            null,
                            uri.getHost(),
                            defaultPort ? -1 : port,
                            uri.getPath(),
                            null,
                            null)
                    .toASCIIString();
        } catch (java.net.URISyntaxException ex) {
            throw new IllegalArgumentException("Invalid member application URL", ex);
        }
    }

    private static boolean hasPublicHostname(String host) {
        if (host == null) return false;
        String name = host.toLowerCase(java.util.Locale.ROOT).replaceFirst("\\.$", "");
        // Require a DNS name, excluding numeric IP spellings and localhost aliases.
        return name.matches("[a-z0-9.-]+\\.[a-z][a-z0-9-]*")
                && !name.endsWith(".localhost");
    }

    public void ensureAvailable() {
        if (!enabled || sender.getIfAvailable() == null) throw unavailable();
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
        if (outbox != null) {
            outbox.enqueue(message, Duration.ofMinutes(30));
            return;
        }
        try {
            mail.send(message);
        } catch (MailException ex) {
            throw unavailable();
        }
    }

    public void sendPasswordReset(String email, String token) {
        JavaMailSender mail = sender.getIfAvailable();
        if (!enabled || mail == null) throw unavailable();
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject("Reset your Athenaeum password");
        message.setText(
                "To reset your Athenaeum password, open this link within 30 minutes:\n"
                        + applicationUrl
                        + "#reset="
                        + token
                        + "\nIf you did not request a password reset, ignore this email.");
        if (outbox != null) {
            outbox.enqueue(message, Duration.ofMinutes(30));
            return;
        }
        try {
            mail.send(message);
        } catch (MailException ex) {
            throw unavailable();
        }
    }

    private ResponseStatusException unavailable() {
        return new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Email delivery is unavailable. Try again later.");
    }
}
