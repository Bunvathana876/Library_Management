package com.library.management.service;

import com.library.management.model.*;
import com.library.management.repository.*;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import com.library.management.util.PasswordPolicy;
import java.security.*;
import java.util.*;

@Service
public class RegistrationService {
    private final JdbcTemplate db;
    private final RegistrationMail mail;
    private final PasswordEncoder encoder;
    private final AppUserRepository users;
    private final MemberRepository members;
    private final SecureRandom random = new SecureRandom();

    public RegistrationService(
            JdbcTemplate db,
            RegistrationMail mail,
            PasswordEncoder encoder,
            AppUserRepository users,
            MemberRepository members) {
        this.db = db;
        this.mail = mail;
        this.encoder = encoder;
        this.users = users;
        this.members = members;
    }

    static String digest(String token) {
        try {
            return HexFormat.of()
                    .formatHex(
                            MessageDigest.getInstance("SHA-256")
                                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private void lock(String email) {
        db.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", email);
    }

    @Transactional
    public void request(String email, boolean resend) {
        lock(email);
        db.update("DELETE FROM registration_tokens WHERE expires_at <= now()");
        db.update("DELETE FROM membership_claims WHERE expires_at <= now()");
        Boolean keep =
                db.queryForObject(
                        """
                        SELECT EXISTS(SELECT 1 FROM registration_tokens WHERE email=? AND
                            (NOT ? OR sent_at > now() - interval '1 minute'))
                        """,
                        Boolean.class,
                        email,
                        resend);
        if (Boolean.TRUE.equals(keep)) return;
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.update(
                """
INSERT INTO registration_tokens(email,token_hash,expires_at) VALUES(?,?,now()+interval '30 minutes')
ON CONFLICT(email) DO UPDATE SET token_hash=excluded.token_hash, expires_at=excluded.expires_at, sent_at=now()
""",
                email,
                digest(token));
        mail.send(email, token);
    }

    @Transactional
    public String verify(String token, String name, String password) {
        if (!PasswordPolicy.validNewPassword(password))
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, PasswordPolicy.MESSAGE);
        String hash = digest(token);
        String email =
                db
                        .queryForList(
                                "SELECT email FROM registration_tokens WHERE token_hash=?",
                                String.class,
                                hash)
                        .stream()
                        .findFirst()
                        .orElseThrow(RegistrationService::invalid);
        lock(email);
        if (db.update(
                        "DELETE FROM registration_tokens WHERE token_hash=? AND"
                            + " expires_at>clock_timestamp()",
                        hash)
                != 1) throw invalid();
        if (users.findByEmailForUpdate(email).isPresent()) return "SIGN_IN";
        var existing = members.findByEmailIgnoreCase(email);
        String encoded = encoder.encode(password);
        if (existing.isPresent()) {
            Member profile = members.findByIdForUpdate(existing.get().getId()).orElseThrow();
            if (!profile.getEmail().equalsIgnoreCase(email) || profile.getAccount() != null)
                throw invalid();
            db.update(
                    "DELETE FROM membership_claims WHERE member_id=? OR email=?",
                    profile.getId(),
                    email);
            db.update(
                    """
INSERT INTO membership_claims(id,member_id,email,applicant_name,password_hash,expires_at)
VALUES(?,?,?,?,?,now()+interval '7 days')
""",
                    UUID.randomUUID(),
                    profile.getId(),
                    email,
                    name,
                    encoded);
            return "STAFF_APPROVAL";
        }
        activate(
                new Member(name, email),
                email,
                encoded,
                null,
                new java.sql.Timestamp(System.currentTimeMillis()));
        return "ACTIVE";
    }

    public record Claim(UUID id, long memberId, String applicantName, String email) {}

    public List<Claim> claims() {
        return db.query(
                "SELECT id,member_id,applicant_name,email FROM membership_claims WHERE"
                    + " expires_at>now() ORDER BY verified_at",
                (r, n) ->
                        new Claim(
                                r.getObject(1, UUID.class),
                                r.getLong(2),
                                r.getString(3),
                                r.getString(4)));
    }

    @Transactional
    public void approve(UUID id, String staffEmail) {
        var emails =
                db.queryForList("SELECT email FROM membership_claims WHERE id=?", String.class, id);
        if (emails.isEmpty()) throw invalid();
        String email = emails.getFirst();
        lock(email);
        var claim =
                db
                        .queryForList(
                                "SELECT * FROM membership_claims WHERE id=? AND"
                                    + " expires_at>clock_timestamp() FOR UPDATE",
                                id)
                        .stream()
                        .findFirst()
                        .orElseThrow(RegistrationService::invalid);
        var staff = users.findByEmailForUpdate(staffEmail).orElseThrow();
        if (!staff.isEnabled()
                || staff.getRole() == UserRole.MEMBER
                || staffEmail.equalsIgnoreCase(email))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        Member member = members.findByIdForUpdate((Long) claim.get("member_id")).orElseThrow();
        if (member.getAccount() != null
                || !member.getEmail().equalsIgnoreCase(email)
                || !member.isActive()
                || users.findByEmailForUpdate(email).isPresent())
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "Profile changed. Review the claim again.");
        activate(
                member,
                email,
                (String) claim.get("password_hash"),
                staff.getId(),
                (java.sql.Timestamp) claim.get("verified_at"));
        db.update("DELETE FROM membership_claims WHERE id=?", id);
    }

    @Transactional
    public void reject(UUID id, String staffEmail) {
        var claim = db.queryForList("SELECT email FROM membership_claims WHERE id=? AND expires_at>clock_timestamp()", String.class, id);
        if (claim.isEmpty()) throw invalid();
        var staff = users.findByEmailForUpdate(staffEmail).orElseThrow();
        if (!staff.isEnabled() || staff.getRole() == UserRole.MEMBER
                || staffEmail.equalsIgnoreCase(claim.getFirst())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (db.update("DELETE FROM membership_claims WHERE id=? AND expires_at>clock_timestamp()", id) != 1) {
            throw invalid();
        }
    }

    private void activate(
            Member member,
            String email,
            String passwordHash,
            Long staff,
            java.sql.Timestamp verifiedAt) {
        AppUser user = users.save(new AppUser(email, passwordHash, UserRole.MEMBER));
        member.linkAccount(user);
        members.saveAndFlush(member);
        db.update(
                "INSERT INTO"
                    + " registration_activations(account_id,member_id,verified_at,approved_by,action)"
                    + " VALUES(?,?,?,?,?)",
                user.getId(),
                member.getId(),
                verifiedAt,
                staff,
                staff == null ? "NEW_MEMBER" : "APPROVED_CLAIM");
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(
                HttpStatus.GONE, "Verification request is invalid or expired");
    }
}
