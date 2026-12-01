
package com.library.management.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;

import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

@Service
public class JwtService {

    private final JwtEncoder encoder;
    private final String issuer;
    private final long tokenMinutes;

    public JwtService(
            JwtEncoder encoder,
            @Value("${app.jwt.issuer}") String issuer,
            @Value("${app.jwt.access-token-minutes:30}")
            long tokenMinutes
    ) {
        this.encoder = encoder;
        this.issuer = issuer;
        this.tokenMinutes = tokenMinutes;
    }

    public String createToken(Authentication authentication) {

        Instant now = Instant.now();

        if (!authentication.isAuthenticated() || !(authentication.getPrincipal() instanceof AccountPrincipal user)
                || !user.isEnabled()) {
            throw new BadCredentialsException("Account unavailable");
        }
        List<String> roles = List.of(user.getRole().name());

        JwtClaimsSet claims = JwtClaimsSet.builder()
            .issuer(issuer)
            .subject(user.getUsername())
            .issuedAt(now)
            .expiresAt(now.plus(tokenMinutes, ChronoUnit.MINUTES))
            .claim("account_id", Long.toString(user.getAccountId()))
            .claim("roles", roles)
            .claim("token_version", user.getTokenVersion())
            .build();

        JwsHeader header = JwsHeader
            .with(MacAlgorithm.HS256)
            .build();

        return encoder.encode(
            JwtEncoderParameters.from(header, claims)
        ).getTokenValue();
    }

    public long getAccessTokenExpirationSeconds() {
        return tokenMinutes * 60;
    }
}
