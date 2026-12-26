package com.library.management.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.TestConfiguration;

class MailProfileTest {
    @TestConfiguration(proxyBeanMethods = false)
    static class EmptyApplication {}

    @ParameterizedTest
    @CsvSource({"production,true", "'production,staging',false"})
    void loadsMailTransportSettingsForProfile(String profiles, boolean secureTransport) {
        try (var context = new SpringApplicationBuilder(EmptyApplication.class)
                .web(WebApplicationType.NONE)
                .run("--spring.profiles.active=" + profiles, "--spring.config.import=",
                        "--LIBRARY_MEMBER_APP_URL=https://members.example.test/reader/",
                        "--LIBRARY_EMAIL_FROM=sender@example.test",
                        "--SPRING_MAIL_HOST=smtp.example.test")) {
            var env = context.getEnvironment();
            assertEquals("https://members.example.test/reader/", env.getProperty("app.registration.member-url"));
            assertEquals(secureTransport ? "sender@example.test" : "staging@localhost",
                    env.getProperty("app.notifications.email.from"));
            assertEquals("smtp.example.test", env.getProperty("spring.mail.host"));
            for (String setting : new String[]{"auth", "starttls.enable", "starttls.required"}) {
                assertEquals(secureTransport,
                        env.getRequiredProperty("spring.mail.properties.mail.smtp." + setting, Boolean.class));
            }
            assertEquals("ecs", env.getProperty("logging.structured.format.console"));
            assertEquals(secureTransport ? "8081" : "8080", env.getProperty("management.server.port"));
        }
    }
}
