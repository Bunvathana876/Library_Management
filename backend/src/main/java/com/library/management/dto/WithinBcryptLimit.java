package com.library.management.dto;

import com.library.management.util.PasswordBytes;
import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = WithinBcryptLimit.Validator.class)
public @interface WithinBcryptLimit {
    String message() default "Password must be at most 72 UTF-8 bytes";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<WithinBcryptLimit, String> {
        public boolean isValid(String value, ConstraintValidatorContext context) {
            return PasswordBytes.withinBcryptLimit(value);
        }
    }
}
