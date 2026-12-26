
package com.library.management.repository;

import com.library.management.model.AppUser;
import com.library.management.model.UserRole;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface AppUserRepository
        extends JpaRepository<AppUser, Long> {

    Optional<AppUser> findByEmail(String email);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select u from AppUser u where u.id = :id")
    Optional<AppUser> findByIdForUpdate(@org.springframework.data.repository.query.Param("id") Long id);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select u from AppUser u where lower(u.email) = lower(:email)")
    Optional<AppUser> findByEmailForUpdate(@org.springframework.data.repository.query.Param("email") String email);

    boolean existsByEmail(String email);

    boolean existsByRole(UserRole role);

    @Query(value = "SELECT id FROM app_users WHERE role = 'ADMIN' AND enabled ORDER BY id FOR UPDATE",
        nativeQuery = true)
    List<Long> lockActiveAdminIds();

    long countByRoleAndEnabledTrue(UserRole role);
}
