package com.library.management.controller;

import com.library.management.dto.RegisterRequest;
import com.library.management.dto.ValidNewPassword;
import com.library.management.service.RegistrationLimits;
import com.library.management.service.RegistrationService;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api")
public class RegistrationController {
    public record VerifyRequest(
            @NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{43}") String token,
            @NotBlank @Size(max = 120) String fullName,
            @ValidNewPassword String password) {}

    public record Approval(@NotNull @AssertTrue Boolean identityChecked) {}

    private final RegistrationService service;
    private final RegistrationLimits limits;

    public RegistrationController(RegistrationService service, RegistrationLimits limits) {
        this.service = service;
        this.limits = limits;
    }

    @PostMapping({"/auth/register", "/auth/resend"})
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void request(@Valid @RequestBody RegisterRequest input, HttpServletRequest request) {
        String email = input.email().trim().toLowerCase(Locale.ROOT);
        limits.check("send:" + request.getRemoteAddr(), 30);
        limits.check("email:" + email, 5);
        service.request(email, request.getRequestURI().endsWith("/resend"));
    }

    @PostMapping("/auth/verify")
    public Map<String, String> verify(
            @Valid @RequestBody VerifyRequest input, HttpServletRequest request) {
        limits.check("verify:" + request.getRemoteAddr(), 40);
        return Map.of(
                "status", service.verify(input.token(), input.fullName().trim(), input.password()));
    }

    @GetMapping("/membership-claims")
    public List<RegistrationService.Claim> claims() {
        return service.claims();
    }

    @PostMapping("/membership-claims/{id}/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void approve(
            @PathVariable UUID id,
            @Valid @RequestBody Approval approval,
            @AuthenticationPrincipal Jwt staff) {
        service.approve(id, staff.getSubject());
    }

    @PostMapping("/membership-claims/{id}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@PathVariable UUID id, @AuthenticationPrincipal Jwt staff) {
        service.reject(id, staff.getSubject());
    }
}
