package com.library.management.controller;

import com.library.management.service.BookSuggestionService;
import com.library.management.service.MemberService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
public class BookSuggestionController {
    public record Request(@NotBlank @Size(max = 200) String title, @NotBlank @Size(max = 150) String author) {}

    private final BookSuggestionService suggestions;
    private final MemberService members;

    public BookSuggestionController(BookSuggestionService suggestions, MemberService members) {
        this.suggestions = suggestions;
        this.members = members;
    }

    @PostMapping("/api/me/book-suggestions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void suggest(@Valid @RequestBody Request request, @AuthenticationPrincipal Jwt jwt) {
        long memberId = members.ensureMemberForEmail(jwt.getSubject(), null).getId();
        suggestions.submit(memberId, request.title(), request.author());
    }

    @GetMapping("/api/me/book-suggestions")
    public List<BookSuggestionService.ReaderSuggestion> mine(@AuthenticationPrincipal Jwt jwt) {
        long memberId = members.findLinkedMemberForEmail(jwt.getSubject())
            .orElseGet(() -> members.ensureMemberForEmail(jwt.getSubject(), null))
            .getId();
        return suggestions.forMember(memberId);
    }

    @GetMapping("/api/book-suggestions")
    public List<BookSuggestionService.Suggestion> pending() {
        return suggestions.pending();
    }

    @DeleteMapping("/api/book-suggestions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void dismiss(@PathVariable long id) {
        suggestions.dismiss(id);
    }
}
