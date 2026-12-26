
package com.library.management.service;

import com.library.management.dto.BookCopyRequest;
import com.library.management.dto.BookCopyResponse;
import com.library.management.dto.BookRequest;
import com.library.management.exception.BookNotFoundException;
import com.library.management.exception.BusinessRuleException;
import com.library.management.exception.ResourceNotFoundException;
import com.library.management.model.Book;
import com.library.management.model.BookCopy;
import com.library.management.model.BookCopyStatus;
import com.library.management.model.HoldStatus;
import com.library.management.repository.BookCopyRepository;
import com.library.management.repository.BookRepository;
import com.library.management.repository.HoldRepository;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookServiceTest {

    @Mock
    private BookRepository bookRepository;

    @InjectMocks
    private BookService bookService;

    @Test
    void shouldFindBookById() {
        Book book = new Book(
            "Clean Code", "Robert C. Martin", 2008
        );

        when(bookRepository.findById(1L))
            .thenReturn(Optional.of(book));

        Book result = bookService.getBookById(1L);

        assertEquals("Clean Code", result.getTitle());
        verify(bookRepository).findById(1L);
    }

    @Test
    void shouldThrowWhenBookMissing() {
        when(bookRepository.findById(999L))
            .thenReturn(Optional.empty());

        assertThrows(
            BookNotFoundException.class,
            () -> bookService.getBookById(999L)
        );
    }

    @Test
    void shouldCreateBook() {
        BookRequest request = new BookRequest(
            "Spring Boot", "John Smith", 2025
        );

        when(bookRepository.save(any(Book.class)))
            .thenAnswer(call -> call.getArgument(0));

        Book result = bookService.createBook(request);

        assertEquals("Spring Boot", result.getTitle());
        verify(bookRepository).save(any(Book.class));
    }

    @Test
    void shouldNormalizeIsbnAndUpgradeCoverUrlWhenCreatingBook() {
        BookRequest request = new BookRequest(
            " Clean Code ",
            " Robert C. Martin ",
            2008,
            "978-0-13-235088-4",
            " Prentice Hall ",
            "http://covers.openlibrary.org/b/id/15126503-L.jpg"
        );

        when(bookRepository.save(any(Book.class)))
            .thenAnswer(call -> call.getArgument(0));

        Book result = bookService.createBook(request);

        assertEquals("Clean Code", result.getTitle());
        assertEquals("Robert C. Martin", result.getAuthor());
        assertEquals("9780132350884", result.getIsbn());
        assertEquals("Prentice Hall", result.getPublisher());
        assertEquals("https://covers.openlibrary.org/b/id/15126503-L.jpg", result.getCoverUrl());
    }

    @Test
    void shouldRejectInvalidIsbnChecksum() {
        BookRequest request = new BookRequest(
            "Clean Code",
            "Robert C. Martin",
            2008,
            "9780132350885",
            null,
            null
        );

        assertThrows(ResponseStatusException.class, () -> bookService.createBook(request));
        verify(bookRepository, never()).save(any());
    }

    @Test
    void shouldSearchBooksWithNormalizedIsbnKeyword() {
        Book cleanCode = new Book("Clean Code", "Robert C. Martin", 2008, "9780132350884", "Prentice Hall", null);
        when(bookRepository.searchBooks("978-0-13-235088-4", "9780132350884"))
            .thenReturn(List.of(cleanCode));

        List<Book> results = bookService.getAllBooks(" 978-0-13-235088-4 ");

        assertEquals(1, results.size());
        verify(bookRepository).searchBooks("978-0-13-235088-4", "9780132350884");
    }

    @Test
    void shouldFilterBooksByCategoryAndEnrichCopyAndHoldSummaries() {
        HoldRepository holdRepository = mock(HoldRepository.class);
        BookCopyRepository bookCopyRepository = mock(BookCopyRepository.class);
        BookSuggestionService suggestions = mock(BookSuggestionService.class);
        BookService fullService = new BookService(bookRepository, holdRepository, bookCopyRepository, suggestions);

        Book csBook = new Book("DDIA", "Martin Kleppmann", 2017, null, null, null, " Computer Science ", "CS-1");
        ReflectionTestUtils.setField(csBook, "id", 1L);
        Book fictionBook = new Book("Dune", "Frank Herbert", 1965, null, null, null, "Fiction", "F-1");
        ReflectionTestUtils.setField(fictionBook, "id", 2L);
        Book uncategorized = new Book("Unknown", "Anon", 2000);
        ReflectionTestUtils.setField(uncategorized, "id", 3L);

        when(bookRepository.findByNormalizedCategory("computer science")).thenReturn(List.of(csBook));
        when(holdRepository.countActiveHoldsByBookIds(eq(List.of(1L)), anyCollection()))
            .thenReturn(List.<Object[]>of(new Object[]{1L, 2L}));
        when(holdRepository.findBookIdsByBookIdInAndStatus(List.of(1L), HoldStatus.READY_FOR_PICKUP)).thenReturn(Set.of(1L));
        when(bookCopyRepository.countCopiesByBookIdsAndStatus(List.of(1L))).thenReturn(List.of(
            new Object[]{1L, BookCopyStatus.AVAILABLE, 1L},
            new Object[]{1L, BookCopyStatus.LOANED, 2L},
            new Object[]{1L, BookCopyStatus.ON_HOLD, 1L}
        ));

        List<Book> results = fullService.getAllBooks("", "  computer science ");

        assertEquals(1, results.size());
        Book enriched = results.getFirst();
        assertEquals("DDIA", enriched.getTitle());
        assertEquals(2, enriched.getActiveHoldCount());
        assertTrue(enriched.isReservedForPickup());
        assertEquals(4, enriched.getTotalCopies());
        assertEquals(1, enriched.getAvailableCopies());
        assertEquals(2, enriched.getLoanedCopies());
        assertEquals(1, enriched.getOnHoldCopies());
    }

    @Test
    void shouldUpdateAndDeleteBooksWithLockingAndThrowWhenMissing() {
        HoldRepository holdRepository = mock(HoldRepository.class);
        BookCopyRepository bookCopyRepository = mock(BookCopyRepository.class);
        BookService fullService = new BookService(bookRepository, holdRepository, bookCopyRepository, null);

        Book existing = new Book("Old Title", "Old Author", 2000);
        ReflectionTestUtils.setField(existing, "id", 5L);
        when(bookRepository.findByIdForUpdate(5L)).thenReturn(Optional.of(existing));
        when(bookRepository.save(existing)).thenReturn(existing);
        when(bookCopyRepository.countCopiesByBookIdsAndStatus(List.of(5L))).thenReturn(List.of());

        BookRequest updateReq = new BookRequest(
            " New Title ", " New Author ", 2022,
            "978-0-13-235088-4", " Pub ", "/images/cover.webp", " Tech ", " A-1 ", null
        );
        Book updated = fullService.updateBook(5L, updateReq);
        assertEquals("New Title", updated.getTitle());
        assertEquals("New Author", updated.getAuthor());
        assertEquals(2022, updated.getPublicationYear());
        assertEquals("9780132350884", updated.getIsbn());
        assertEquals("Pub", updated.getPublisher());
        assertEquals("/images/cover.webp", updated.getCoverUrl());
        assertEquals("Tech", updated.getCategory());
        assertEquals("A-1", updated.getShelfLocation());

        fullService.deleteBook(5L);
        verify(bookRepository).delete(existing);

        when(bookRepository.findByIdForUpdate(999L)).thenReturn(Optional.empty());
        assertThrows(BookNotFoundException.class, () -> fullService.updateBook(999L, updateReq));
        assertThrows(BookNotFoundException.class, () -> fullService.deleteBook(999L));
    }

    @Test
    void shouldAddCopiesWithAutoOrCustomBarcodeAndValidateConstraints() {
        BookCopyRepository bookCopyRepository = mock(BookCopyRepository.class);
        BookService fullService = new BookService(bookRepository, null, bookCopyRepository, null);

        Book book = new Book("Clean Code", "Robert C. Martin", 2008, null, null, null, "CS", "CS-10");
        ReflectionTestUtils.setField(book, "id", 1L);
        book.setAvailable(false);

        when(bookRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(book));
        when(bookCopyRepository.findAllByBookIdOrderByIdAsc(1L)).thenReturn(List.of(
            new BookCopy(book, "CPY-0001-01", BookCopyStatus.LOANED, "CS-10", null),
            new BookCopy(book, "CPY-0001-02", BookCopyStatus.DAMAGED, "CS-10", null)
        ));
        when(bookCopyRepository.existsByBarcodeIgnoreCase("CPY-0001-03")).thenReturn(false);
        when(bookCopyRepository.countByBookIdAndStatus(1L, BookCopyStatus.AVAILABLE)).thenReturn(1L);
        when(bookCopyRepository.save(any(BookCopy.class))).thenAnswer(inv -> {
            BookCopy copy = inv.getArgument(0);
            ReflectionTestUtils.setField(copy, "id", 30L);
            return copy;
        });

        BookCopyResponse autoAdded = fullService.addCopy(1L, new BookCopyRequest(null, "  ", "Good", null));
        assertEquals("CPY-0001-03", autoAdded.barcode());
        assertEquals(BookCopyStatus.AVAILABLE, autoAdded.status());
        assertEquals("CS-10", autoAdded.shelfLocation());
        assertEquals("Good", autoAdded.conditionNotes());
        assertTrue(book.isAvailable());

        when(bookCopyRepository.existsByBarcodeIgnoreCase("CUSTOM-01")).thenReturn(false);
        BookCopyResponse customAdded = fullService.addCopy(
            1L, new BookCopyRequest(" custom-01 ", "CS-20", null, BookCopyStatus.DAMAGED)
        );
        assertEquals("CUSTOM-01", customAdded.barcode());
        assertEquals(BookCopyStatus.DAMAGED, customAdded.status());
        assertEquals("CS-20", customAdded.shelfLocation());

        when(bookCopyRepository.existsByBarcodeIgnoreCase("DUP-01")).thenReturn(true);
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.addCopy(1L, new BookCopyRequest("dup-01", null, null, null))
        );
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.addCopy(1L, new BookCopyRequest(null, null, null, BookCopyStatus.LOANED))
        );
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.addCopy(1L, new BookCopyRequest(null, null, null, BookCopyStatus.ON_HOLD))
        );
    }

    @Test
    void shouldUpdateAndDeleteCopiesWhileEnforcingStatusAndLastCopyGuards() {
        BookCopyRepository bookCopyRepository = mock(BookCopyRepository.class);
        BookService fullService = new BookService(bookRepository, null, bookCopyRepository, null);

        Book book = new Book("DDIA", "Martin Kleppmann", 2017);
        ReflectionTestUtils.setField(book, "id", 1L);
        BookCopy availableCopy = new BookCopy(book, "CPY-0001-01", BookCopyStatus.AVAILABLE, "Shelf A", "Mint");
        ReflectionTestUtils.setField(availableCopy, "id", 10L);
        BookCopy loanedCopy = new BookCopy(book, "CPY-0001-02", BookCopyStatus.LOANED, "Shelf A", null);
        ReflectionTestUtils.setField(loanedCopy, "id", 11L);

        when(bookRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(book));
        when(bookCopyRepository.findByIdAndBookIdForUpdate(10L, 1L)).thenReturn(Optional.of(availableCopy));
        when(bookCopyRepository.findByIdAndBookIdForUpdate(11L, 1L)).thenReturn(Optional.of(loanedCopy));
        when(bookCopyRepository.findByIdAndBookIdForUpdate(99L, 1L)).thenReturn(Optional.empty());
        when(bookCopyRepository.save(any(BookCopy.class))).thenAnswer(inv -> inv.getArgument(0));
        when(bookCopyRepository.countByBookIdAndStatus(1L, BookCopyStatus.AVAILABLE)).thenReturn(0L);

        // Update status + clear conditionNotes with blank string, preserve shelfLocation when null
        BookCopyResponse updated = fullService.updateCopy(
            1L, 10L, new BookCopyRequest(null, null, "   ", BookCopyStatus.DAMAGED)
        );
        assertEquals(BookCopyStatus.DAMAGED, updated.status());
        assertEquals("Shelf A", updated.shelfLocation());
        assertNull(updated.conditionNotes());
        assertFalse(book.isAvailable());

        // Reject invalid status transitions and missing/mismatched copy
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.updateCopy(1L, 11L, new BookCopyRequest(null, null, null, BookCopyStatus.AVAILABLE))
        );
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.updateCopy(1L, 10L, new BookCopyRequest(null, null, null, BookCopyStatus.ON_HOLD))
        );
        assertThrows(
            ResourceNotFoundException.class,
            () -> fullService.updateCopy(1L, 99L, new BookCopyRequest(null, null, null, BookCopyStatus.AVAILABLE))
        );

        // Reject deleting loaned copy or last remaining copy; allow deleting extra non-loaned copy
        assertThrows(BusinessRuleException.class, () -> fullService.deleteCopy(1L, 11L));

        when(bookCopyRepository.findAllByBookIdOrderByIdAsc(1L)).thenReturn(List.of(availableCopy));
        assertThrows(BusinessRuleException.class, () -> fullService.deleteCopy(1L, 10L));

        when(bookCopyRepository.findAllByBookIdOrderByIdAsc(1L)).thenReturn(List.of(availableCopy, loanedCopy));
        fullService.deleteCopy(1L, 10L);
        verify(bookCopyRepository).delete(availableCopy);
    }
}
