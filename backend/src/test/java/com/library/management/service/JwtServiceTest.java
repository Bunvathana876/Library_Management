package com.library.management.service;

import com.library.management.config.JwtConfig;
import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.FactorGrantedAuthority;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.util.ReflectionTestUtils;

import javax.crypto.KeyGenerator;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class JwtServiceTest {
    private static final String ISSUER = "library-management";
    private final AppUser user = new AppUser("admin@library.local", "test-hash", UserRole.ADMIN);
    private final JwtEncoder encoder;
    private final JwtDecoder decoder;

    JwtServiceTest() throws Exception {
        var key = KeyGenerator.getInstance("HmacSHA256").generateKey();
        var users = mock(AppUserRepository.class);
        ReflectionTestUtils.setField(user, "id", 42L);
        when(users.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        var config = new JwtConfig();
        encoder = config.jwtEncoder(key);
        decoder = config.jwtDecoder(key, ISSUER, users);
    }

    @Test
    void signsAccountSnapshotAndIncludesOnlyApplicationRoles() {
        var service = new JwtService(encoder, ISSUER, 30);
        var principal = new AccountPrincipal(user);
        var authentication = UsernamePasswordAuthenticationToken.authenticated(principal, null,
            List.of(FactorGrantedAuthority.fromAuthority(FactorGrantedAuthority.PASSWORD_AUTHORITY)));

        Jwt jwt = decoder.decode(service.createToken(authentication));
        assertEquals("42", jwt.getClaimAsString("account_id"));
        assertEquals(user.getEmail(), jwt.getSubject());
        assertEquals(user.getTokenVersion(), jwt.getClaimAsString("token_version"));
        assertEquals(List.of("ADMIN"), jwt.getClaimAsStringList("roles"));
        assertEquals(1800L, service.getAccessTokenExpirationSeconds());
        assertEquals(jwt.getIssuedAt().plusSeconds(1800), jwt.getExpiresAt());
    }

    @Test
    void rejectsSignedLegacyTokenWithoutAccountId() {
        var claims = JwtClaimsSet.builder().issuer(ISSUER).subject(user.getEmail())
            .expiresAt(Instant.now().plusSeconds(300))
            .claim("roles", List.of("ADMIN")).claim("token_version", user.getTokenVersion()).build();
        var header = JwsHeader.with(MacAlgorithm.HS256).build();
        String legacy = encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        assertThrows(JwtValidationException.class, () -> decoder.decode(legacy));
    }
}
