package com.library.management.service;

import com.library.management.exception.BusinessRuleException;
import com.library.management.model.Book;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class BookSuggestionService {
    public record Suggestion(long id, String title, String author) {}

    private final JdbcTemplate jdbc;

    public BookSuggestionService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // Serialize submissions with acquisitions so a suggestion cannot slip past a concurrent book addition.
    void lockQueue() {
        jdbc.execute("LOCK TABLE book_suggestions IN SHARE ROW EXCLUSIVE MODE");
    }

    @Transactional
    public void submit(long memberId, String title, String author) {
        lockQueue();
        String cleanTitle = title.strip();
        String cleanAuthor = author.strip();
        Boolean inCatalog = jdbc.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM books WHERE lower(title) = lower(?) AND lower(author) = lower(?))
            """, Boolean.class, cleanTitle, cleanAuthor);
        if (Boolean.TRUE.equals(inCatalog)) {
            throw new BusinessRuleException("This book is already in the catalog.");
        }
        jdbc.update("""
            INSERT INTO book_suggestions(member_id, title, author) VALUES (?, ?, ?) ON CONFLICT DO NOTHING
            """, memberId, cleanTitle, cleanAuthor);
    }

    public record ReaderSuggestion(long id, String title, String author, String status, Long bookId) {}

    public List<ReaderSuggestion> forMember(long memberId) {
        // Fulfillment already records a durable, member-owned acquisition notice.
        return jdbc.query("""
            SELECT id, title, author, 'PENDING' AS status, NULL::bigint AS book_id
            FROM book_suggestions WHERE member_id = ?
            UNION ALL
            SELECT n.id, COALESCE(b.title, n.message), b.author, 'ADDED', n.book_id
            FROM notifications n LEFT JOIN books b ON b.id = n.book_id
            WHERE n.recipient_member_id = ? AND n.type = 'SUGGESTED_BOOK_ADDED'
            ORDER BY status DESC, id DESC
            """, (rs, row) -> new ReaderSuggestion(rs.getLong("id"), rs.getString("title"),
                rs.getString("author"), rs.getString("status"), rs.getObject("book_id", Long.class)),
            memberId, memberId);
    }

    public List<Suggestion> pending() {
        return jdbc.query("""
            SELECT DISTINCT ON (lower(title), lower(author)) id, title, author FROM book_suggestions
            ORDER BY lower(title), lower(author), id
            """, (rs, row) -> new Suggestion(rs.getLong("id"), rs.getString("title"), rs.getString("author")));
    }

    void fulfill(Book book, Long suggestionId) {
        String title = book.getTitle();
        String author = book.getAuthor();
        if (suggestionId != null) {
            List<Suggestion> selected = jdbc.query("SELECT id, title, author FROM book_suggestions WHERE id = ?",
                (rs, row) -> new Suggestion(rs.getLong("id"), rs.getString("title"), rs.getString("author")), suggestionId);
            if (selected.isEmpty()) throw new BusinessRuleException("This suggestion has already been handled.");
            title = selected.getFirst().title();
            author = selected.getFirst().author();
        }
        jdbc.update("""
            WITH filled AS (
                DELETE FROM book_suggestions
                WHERE (lower(title) = lower(?) AND lower(author) = lower(?))
                   OR (lower(title) = lower(?) AND lower(author) = lower(?))
                RETURNING member_id
            )
            INSERT INTO notifications (recipient_email, recipient_member_id, type, title, message, reference_key, book_id)
            SELECT m.email, m.id, 'SUGGESTED_BOOK_ADDED', 'Your suggested book is in the catalog', ?, ?, ?
            FROM members m WHERE m.id IN (SELECT member_id FROM filled)
            """, title, author, book.getTitle(), book.getAuthor(), book.getTitle() + " by " + book.getAuthor(),
            "SUGGESTED_BOOK_ADDED:" + book.getId(), book.getId());
    }
}
