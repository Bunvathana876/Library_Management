package com.library.management;

import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class RefreshSessionIntegrationTest extends PostgresIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;

    @Test
    void loginRefreshRotationLogoutAndAccountRevocation() throws Exception {
        String email = UUID.randomUUID() + "@refresh.test";
        String password = "StrongReaderPassword123!";
        AppUser user = users.save(new AppUser(email, encoder.encode(password), UserRole.MEMBER));

        var login = mvc.perform(post("/api/auth/login").secure(true)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"))
            .andExpect(status().isOk()).andReturn();
        String firstCookie = login.getResponse().getHeader("Set-Cookie");
        assertNotNull(firstCookie);
        assertTrue(firstCookie.contains("HttpOnly"));
        assertTrue(firstCookie.contains("Secure"));
        assertTrue(firstCookie.contains("SameSite=Strict"));
        String firstToken = firstCookie.split(";", 2)[0].split("=", 2)[1];

        var refreshed = mvc.perform(post("/api/auth/refresh")
                .cookie(new jakarta.servlet.http.Cookie("athenaeum_refresh", firstToken)))
            .andExpect(status().isOk()).andReturn();
        String secondToken = refreshed.getResponse().getHeader("Set-Cookie")
                .split(";", 2)[0].split("=", 2)[1];
        assertNotEquals(firstToken, secondToken);
        mvc.perform(post("/api/auth/refresh")
                .cookie(new jakarta.servlet.http.Cookie("athenaeum_refresh", firstToken)))
            .andExpect(status().isUnauthorized());

        mvc.perform(post("/api/auth/logout")
                .cookie(new jakarta.servlet.http.Cookie("athenaeum_refresh", secondToken)))
            .andExpect(status().isNoContent());
        mvc.perform(post("/api/auth/refresh")
                .cookie(new jakarta.servlet.http.Cookie("athenaeum_refresh", secondToken)))
            .andExpect(status().isUnauthorized());

        String activeToken = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getHeader("Set-Cookie")
            .split(";", 2)[0].split("=", 2)[1];

        user = users.findById(user.getId()).orElseThrow();
        user.setEnabled(false);
        users.save(user);
        mvc.perform(post("/api/auth/refresh")
                .cookie(new jakarta.servlet.http.Cookie("athenaeum_refresh", activeToken)))
            .andExpect(status().isUnauthorized());
    }
}
