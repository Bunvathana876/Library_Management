
package com.library.management.dto;

import com.library.management.model.UserRole;

import jakarta.validation.constraints.*;

public record CreateAccountRequest(

    @NotBlank
    @Email
    String email,

    @ValidNewPassword
    String password,

    @NotNull
    UserRole role,

    @Size(max = 120)
    String fullName

) {
    public CreateAccountRequest(String email, String password, UserRole role) {
        this(email, password, role, null);
    }
}
