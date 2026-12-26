
package com.library.management.controller;

import com.library.management.dto.ChangePasswordRequest;
import com.library.management.dto.CompletePasswordResetRequest;
import com.library.management.dto.ForgotPasswordRequest;
import com.library.management.dto.LoginRequest;
import com.library.management.dto.LoginResponse;
import com.library.management.service.AccountService;
import com.library.management.service.JwtService;
import com.library.management.service.LoginLimits;
import com.library.management.service.PasswordResetLimits;
import com.library.management.service.PasswordResetService;
import com.library.management.service.RefreshSessionService;
import com.library.management.service.AccountPrincipal;
import com.library.management.util.PasswordPolicy;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.beans.factory.annotation.Autowired;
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
    private static final String REFRESH_COOKIE = "athenaeum_refresh";

    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final AccountService accountService;
    private final LoginLimits limits;
    private final PasswordResetService passwordResetService;
    private final PasswordResetLimits passwordResetLimits;
    private final RefreshSessionService refreshSessions;

    public AuthController(
            AuthenticationManager authenticationManager,
            JwtService jwtService,
            AccountService accountService,
            LoginLimits limits,
            PasswordResetService passwordResetService,
            PasswordResetLimits passwordResetLimits
    ) {
        this(authenticationManager, jwtService, accountService, limits,
                passwordResetService, passwordResetLimits, null);
    }

    @Autowired
    public AuthController(AuthenticationManager authenticationManager, JwtService jwtService,
            AccountService accountService, LoginLimits limits,
            PasswordResetService passwordResetService, PasswordResetLimits passwordResetLimits,
            RefreshSessionService refreshSessions) {
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.accountService = accountService;
        this.limits = limits;
        this.passwordResetService = passwordResetService;
        this.passwordResetLimits = passwordResetLimits;
        this.refreshSessions = refreshSessions;
    }

    @PostMapping("/login")
    public LoginResponse loginHttp(@Valid @RequestBody LoginRequest request,
            HttpServletRequest http, HttpServletResponse response) {
        LoginResponse result = login(request, http);
        if (refreshSessions != null) {
            var account = accountService.findByEmail(request.email());
            var issued = refreshSessions.issue(account.getId());
            response.addHeader("Set-Cookie", cookie(issued.token(), http.isSecure(),
                    RefreshSessionService.LIFETIME.getSeconds()));
        }
        return result;
    }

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

    @PostMapping("/refresh")
    public LoginResponse refresh(@CookieValue(name = REFRESH_COOKIE, required = false) String token,
            HttpServletRequest http, HttpServletResponse response) {
        var issued = refreshSessions.rotate(token);
        var principal = new AccountPrincipal(issued.account());
        Authentication authentication = UsernamePasswordAuthenticationToken.authenticated(
                principal, null, principal.getAuthorities());
        response.addHeader("Set-Cookie", cookie(issued.token(), http.isSecure(),
                RefreshSessionService.LIFETIME.getSeconds()));
        return new LoginResponse(jwtService.createToken(authentication), "Bearer",
                jwtService.getAccessTokenExpirationSeconds());
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@CookieValue(name = REFRESH_COOKIE, required = false) String token,
            HttpServletRequest http, HttpServletResponse response) {
        refreshSessions.revoke(token);
        response.addHeader("Set-Cookie", cookie("", http.isSecure(), 0));
    }

    private static String cookie(String token, boolean secure, long maxAge) {
        return ResponseCookie.from(REFRESH_COOKIE, token)
                .httpOnly(true).secure(secure).sameSite("Strict")
                .path("/api/auth").maxAge(maxAge).build().toString();
    }

    @PostMapping("/forgot-password")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void forgotPassword(
            @Valid @RequestBody ForgotPasswordRequest request, HttpServletRequest http
    ) {
        String email = request.email().trim().toLowerCase(Locale.ROOT);
        passwordResetLimits.checkForgot(http.getRemoteAddr(), email);
        passwordResetService.request(email);
    }

    @PostMapping("/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(
            @Valid @RequestBody CompletePasswordResetRequest request, HttpServletRequest http
    ) {
        passwordResetLimits.checkReset(http.getRemoteAddr());
        passwordResetService.reset(request.token(), request.password());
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
