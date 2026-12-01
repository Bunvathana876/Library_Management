package com.library.management.service;

import com.library.management.model.AppUser;
import com.library.management.model.UserRole;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.User;

import java.util.List;

public final class AccountPrincipal extends User {
    private final long accountId;
    private final String tokenVersion;
    private final UserRole role;

    public AccountPrincipal(AppUser account) {
        super(account.getEmail(), account.getPasswordHash(), account.isEnabled(), true, true, true,
            List.of(new SimpleGrantedAuthority("ROLE_" + account.getRole().name())));
        this.accountId = account.getId();
        this.tokenVersion = account.getTokenVersion();
        this.role = account.getRole();
    }

    public long getAccountId() { return accountId; }
    public String getTokenVersion() { return tokenVersion; }
    public UserRole getRole() { return role; }
}
