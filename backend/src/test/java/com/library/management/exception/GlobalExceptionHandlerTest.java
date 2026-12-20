package com.library.management.exception;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class GlobalExceptionHandlerTest {

    record SamplePayload(@NotBlank(message = "Name is required") String name) {}

    @RestController
    static class TestController {
        @GetMapping("/test/db-conflict")
        void dbConflict() {
            throw new DataIntegrityViolationException("fk_violation");
        }

        @GetMapping("/test/business-rule")
        void businessRule() {
            throw new BusinessRuleException("Borrowing limit reached");
        }

        @GetMapping("/test/book-missing")
        void bookMissing() {
            throw new BookNotFoundException(42L);
        }

        @GetMapping("/test/resource-missing")
        void resourceMissing() {
            throw new ResourceNotFoundException("Member", 9L);
        }

        @PostMapping("/test/validate")
        void validate(@Valid @RequestBody SamplePayload payload) {
            // Exercised for validation & JSON parse failures.
        }

        @GetMapping("/test/status-with-reason")
        void statusWithReason() {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Try again later");
        }

        @GetMapping("/test/status-without-reason")
        void statusWithoutReason() {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders
            .standaloneSetup(new TestController())
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();
    }

    @Test
    void handlesDataIntegrityViolationAsConflict() throws Exception {
        mockMvc.perform(get("/test/db-conflict"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.status").value(409))
            .andExpect(jsonPath("$.detail").value("This operation violates a database constraint"));
    }

    @Test
    void handlesBusinessRuleAsConflict() throws Exception {
        mockMvc.perform(get("/test/business-rule"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.status").value(409))
            .andExpect(jsonPath("$.detail").value("Borrowing limit reached"));
    }

    @Test
    void handlesBookAndResourceNotFoundAs404() throws Exception {
        mockMvc.perform(get("/test/book-missing"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.status").value(404))
            .andExpect(jsonPath("$.detail").value("Book with ID 42 not found"));

        mockMvc.perform(get("/test/resource-missing"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.status").value(404))
            .andExpect(jsonPath("$.detail").value("Member with ID 9 not found"));
    }

    @Test
    void handlesValidationErrorsWithErrorsMap() throws Exception {
        mockMvc.perform(post("/test/validate")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"   \"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.status").value(400))
            .andExpect(jsonPath("$.detail").value("Request validation failed"))
            .andExpect(jsonPath("$.errors.name").value("Name is required"));
    }

    @Test
    void handlesMalformedJsonAsBadRequest() throws Exception {
        mockMvc.perform(post("/test/validate")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{bad-json"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.status").value(400))
            .andExpect(jsonPath("$.detail").value("Malformed JSON request or invalid field value"));
    }

    @Test
    void handlesResponseStatusExceptionWithAndWithoutReason() throws Exception {
        mockMvc.perform(get("/test/status-with-reason"))
            .andExpect(status().isTooManyRequests())
            .andExpect(jsonPath("$.status").value(429))
            .andExpect(jsonPath("$.detail").value("Try again later"));

        mockMvc.perform(get("/test/status-without-reason"))
            .andExpect(status().isServiceUnavailable())
            .andExpect(jsonPath("$.status").value(503))
            .andExpect(jsonPath("$.detail").doesNotExist());
    }
}
