
package com.library.management.repository;

import com.library.management.model.Book;
import jakarta.persistence.LockModeType;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface BookRepository
        extends JpaRepository<Book, Long> {

    List<Book>
    findByTitleContainingIgnoreCaseOrAuthorContainingIgnoreCase(
        String title,
        String author
    );

    @Query("""
        SELECT b FROM Book b
        WHERE LOWER(b.title) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(b.author) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.publisher, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.category, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.shelfLocation, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.isbn, '')) LIKE LOWER(CONCAT('%', :normalizedKeyword, '%'))
        """)
    List<Book> searchBooks(
        @Param("keyword") String keyword,
        @Param("normalizedKeyword") String normalizedKeyword
    );

    @Query("""
        SELECT b FROM Book b
        WHERE LOWER(TRIM(COALESCE(b.category, ''))) = LOWER(:category)
        """)
    List<Book> findByNormalizedCategory(@Param("category") String category);

    @Query("""
        SELECT b FROM Book b
        WHERE (LOWER(b.title) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(b.author) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.publisher, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.category, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.shelfLocation, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
           OR LOWER(COALESCE(b.isbn, '')) LIKE LOWER(CONCAT('%', :normalizedKeyword, '%')))
          AND LOWER(TRIM(COALESCE(b.category, ''))) = LOWER(:category)
        """)
    List<Book> searchBooksInCategory(
        @Param("keyword") String keyword,
        @Param("normalizedKeyword") String normalizedKeyword,
        @Param("category") String category
    );

    @Query("""
        SELECT DISTINCT b.category
        FROM Book b
        WHERE b.category IS NOT NULL AND TRIM(b.category) <> ''
        ORDER BY b.category ASC
        """)
    List<String> findDistinctCategories();

    @Query(value = """
        SELECT b.* FROM want_to_read w JOIN books b ON b.id = w.book_id
        WHERE w.member_id = :memberId ORDER BY w.saved_at DESC, b.id
        """, nativeQuery = true)
    List<Book> findWantToRead(long memberId);

    @Query(value = "SELECT EXISTS(SELECT 1 FROM loans WHERE book_id = :id)", nativeQuery = true)
    boolean hasLoanHistory(@Param("id") Long id);

    @org.springframework.data.jpa.repository.Modifying
    @Query(value = """
        INSERT INTO want_to_read (member_id, book_id) VALUES (:memberId, :bookId)
        ON CONFLICT (member_id, book_id) DO NOTHING
        """, nativeQuery = true)
    void saveWantToRead(long memberId, long bookId);

    @org.springframework.data.jpa.repository.Modifying
    @Query(value = "DELETE FROM want_to_read WHERE member_id = :memberId AND book_id = :bookId", nativeQuery = true)
    void removeWantToRead(long memberId, long bookId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT b FROM Book b WHERE b.id = :id")
    Optional<Book> findByIdForUpdate(@Param("id") Long id);
}
