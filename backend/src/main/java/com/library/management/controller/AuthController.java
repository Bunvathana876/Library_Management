
package com.library.management.controller;

import com.library.management.dto.ChangePasswordRequest;
import com.library.management.dto.LoginRequest;
import com.library.management.dto.LoginResponse;
import com.library.management.service.AccountService;
import com.library.management.service.JwtService;
import com.library.management.service.LoginLimits;
import com.library.management.util.PasswordPolicy;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.core.annotation.AuthenticationPrincipal;

import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final AccountService accountService;
    private final LoginLimits limits;

    public AuthController(
            AuthenticationManager authenticationManager,
            JwtService jwtService,
            AccountService accountService,
            LoginLimits limits
    ) {
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.accountService = accountService;
        this.limits = limits;
    }

    @PostMapping("/login")
    public LoginResponse login(
            @Valid @RequestBody LoginRequest request, HttpServletRequest http
    ) {
        String email = request.email().trim().toLowerCase(Locale.ROOT);
        var attempt = limits.reserve(http.getRemoteAddr(), email);
        try {
            if (!PasswordPolicy.withinBcryptLimit(request.password())) {
                throw new BadCredentialsException("Invalid credentials");
            }
            Authentication authentication =
                authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(
                        email,
                        request.password()
                    )
                );

            String token = jwtService.createToken(authentication);
            limits.succeeded(attempt);

            return new LoginResponse(
                token,
                "Bearer",
                jwtService.getAccessTokenExpirationSeconds()
            );

        } catch (AuthenticationException exception) {
            throw new ResponseStatusException(
                HttpStatus.UNAUTHORIZED,
                "Invalid email or password"
            );
        }
    }

    @PostMapping("/change-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(
            @Valid @RequestBody ChangePasswordRequest request,
            @AuthenticationPrincipal Jwt jwt
    ) {
        accountService.changeOwnPassword(jwt.getSubject(), request);
    }

    @GetMapping("/me")
    public Map<String, Object> me(
            @AuthenticationPrincipal Jwt jwt
    ) {
        return Map.of(
            "email", jwt.getSubject(),
            "roles", jwt.getClaimAsStringList("roles")
        );
    }
}
