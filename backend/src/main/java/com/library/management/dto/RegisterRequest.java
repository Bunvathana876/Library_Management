package com.library.management.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Credentials are chosen only by the holder of a valid email verification link. */
public record RegisterRequest(@NotBlank @Email @Size(max = 254) String email) {}
