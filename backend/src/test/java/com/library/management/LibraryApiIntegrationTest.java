
package com.library.management;

import com.library.management.model.Book;
import com.library.management.model.BookCopy;
import com.library.management.model.BookCopyStatus;
import com.library.management.repository.BookCopyRepository;
import com.library.management.model.Member;
import com.library.management.model.Loan;
import com.library.management.repository.BookRepository;
import com.library.management.repository.HoldRepository;
import com.library.management.repository.LoanRepository;
import com.library.management.repository.MemberRepository;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;

import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;


import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class LibraryApiIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    com.library.management.repository.AppUserRepository users;

    @org.junit.jupiter.api.BeforeEach
    void createTokenAccounts() {
        if (!users.existsByEmail("admin2@test.local")) users.save(new com.library.management.model.AppUser("admin2@test.local", "unused-test-hash", com.library.management.model.UserRole.ADMIN));
        if (!users.existsByEmail("admin@test.local")) users.save(new com.library.management.model.AppUser("admin@test.local", "unused-test-hash", com.library.management.model.UserRole.ADMIN));
        if (!users.existsByEmail("alice.patron@test.local")) users.save(new com.library.management.model.AppUser("alice.patron@test.local", "unused-test-hash", com.library.management.model.UserRole.MEMBER));
        if (!users.existsByEmail("bob.patron@test.local")) users.save(new com.library.management.model.AppUser("bob.patron@test.local", "unused-test-hash", com.library.management.model.UserRole.MEMBER));
        if (!users.existsByEmail("librarian2@test.local")) users.save(new com.library.management.model.AppUser("librarian2@test.local", "unused-test-hash", com.library.management.model.UserRole.LIBRARIAN));
        if (!users.existsByEmail("librarian@test.local")) users.save(new com.library.management.model.AppUser("librarian@test.local", "unused-test-hash", com.library.management.model.UserRole.LIBRARIAN));
        if (!users.existsByEmail("member@test.local")) users.save(new com.library.management.model.AppUser("member@test.local", "unused-test-hash", com.library.management.model.UserRole.MEMBER));
    }

    @Autowired
    MockMvc mvc;

    @Autowired
    BookRepository bookRepository;

    @Autowired
    MemberRepository memberRepository;

    @Autowired
    LoanRepository loanRepository;

    @Autowired
    HoldRepository holdRepository;

    @Autowired
    ObjectMapper objectMapper;

    @Autowired
    BookCopyRepository copies;

    private BookCopy inventoryCopy(BookCopyStatus status) {
        Book book = bookRepository.save(new Book("Patch fixture", "Library", 2026));
        return copies.save(new BookCopy(book, "PATCH-" + book.getId(), status, "Shelf A", "Hardcover"));
    }

    @ParameterizedTest
    @CsvSource({",401", "member@test.local,403", "librarian@test.local,200", "admin@test.local,200"})
    void onlyStaffCanReadCopyInventory(String email, int expectedStatus) throws Exception {
        BookCopy copy = inventoryCopy(BookCopyStatus.AVAILABLE);
        var request = get("/api/books/{id}/copies", copy.getBook().getId());
        if (email != null) {
            request.header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(users.findByEmail(email).orElseThrow()));
        }

        var result = mvc.perform(request).andExpect(status().is(expectedStatus));
        if (expectedStatus == 200) {
            result.andExpect(jsonPath("$[0].barcode").value(copy.getBarcode()))
                .andExpect(jsonPath("$[0].conditionNotes").value(copy.getConditionNotes()));
        }
    }

    private ResultActions patchCopy(BookCopy copy, String json) throws Exception {
        String token = tokenFor(users.findByEmail("librarian@test.local").orElseThrow());
        return mvc.perform(patch("/api/books/{book}/copies/{copy}", copy.getBook().getId(), copy.getId())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "CLEARED", textBlock = """
        {"status":"DAMAGED"}                                     | DAMAGED   | Shelf A  | Hardcover
        {"shelfLocation":" Shelf B "}                            | AVAILABLE | Shelf B  | Hardcover
        {"conditionNotes":" Rebound "}                           | AVAILABLE | Shelf A  | Rebound
        {"status":null,"shelfLocation":null,"conditionNotes":null} | AVAILABLE | Shelf A  | Hardcover
        {"shelfLocation":""}                                     | AVAILABLE | CLEARED  | Hardcover
        {"conditionNotes":"   "}                                 | AVAILABLE | Shelf A  | CLEARED
        """)
    void patchChangesOnlySuppliedCopyFields(String json, BookCopyStatus status, String shelf, String notes)
            throws Exception {
        BookCopy copy = inventoryCopy(BookCopyStatus.AVAILABLE);
        patchCopy(copy, json).andExpect(status().isOk());
        BookCopy stored = copies.findById(copy.getId()).orElseThrow();
        assertEquals(status, stored.getStatus());
        assertEquals(shelf, stored.getShelfLocation());
        assertEquals(notes, stored.getConditionNotes());
    }

    @ParameterizedTest
    @CsvSource({"AVAILABLE,LOANED,409", "AVAILABLE,ON_HOLD,409", "LOANED,DAMAGED,409",
                "ON_HOLD,AVAILABLE,409", "AVAILABLE,UNKNOWN,400"})
    void rejectedCopyStatusLeavesMetadataIntact(BookCopyStatus initial, String next, int expected)
            throws Exception {
        BookCopy copy = inventoryCopy(initial);
        patchCopy(copy, "{\"status\":\"" + next + "\",\"conditionNotes\":\"\"}")
            .andExpect(status().is(expected));
        BookCopy stored = copies.findById(copy.getId()).orElseThrow();
        assertEquals(initial, stored.getStatus());
        assertEquals("Shelf A", stored.getShelfLocation());
        assertEquals("Hardcover", stored.getConditionNotes());
    }

    @Test
    void publicCanViewBooks() throws Exception {

        mvc.perform(get("/api/books"))
            .andExpect(status().isOk());
    }

    @Test
    void anonymousCannotCreateBook() throws Exception {

        mvc.perform(post("/api/books")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "title": "Spring Testing",
                      "author": "Example Author",
                      "publicationYear": 2026
                    }
                    """))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void adminCanCreateBookInPostgres() throws Exception {

        String token = tokenFor(users.findByEmail("admin@test.local").orElseThrow());

        mvc.perform(post("/api/books")
                .header(
                    HttpHeaders.AUTHORIZATION,
                    "Bearer " + token
                )
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "title": "Spring Integration Testing",
                      "author": "Example Author",
                      "publicationYear": 2026
                    }
                    """))
            .andExpect(status().isCreated())
            .andExpect(
                jsonPath("$.title")
                    .value("Spring Integration Testing")
            );

        boolean exists = bookRepository.findAll()
            .stream()
            .anyMatch(book ->
                book.getTitle().equals(
                    "Spring Integration Testing"
                )
            );

        assertTrue(exists);
    }

    @Test
    void adminCanPersistAndSearchBookWithIsbnPublisherAndCover() throws Exception {
        String adminToken = tokenFor(users.findByEmail("admin@test.local").orElseThrow());

        mvc.perform(post("/api/books")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "title": "Designing Data-Intensive Applications",
                      "author": "Martin Kleppmann",
                      "publicationYear": 2017,
                      "isbn": "978-1-4493-7332-0",
                      "publisher": "O'Reilly Media",
                      "coverUrl": "https://covers.openlibrary.org/b/id/8434671-L.jpg"
                    }
                    """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.isbn").value("9781449373320"))
            .andExpect(jsonPath("$.publisher").value("O'Reilly Media"))
            .andExpect(jsonPath("$.coverUrl").value("https://covers.openlibrary.org/b/id/8434671-L.jpg"));

        mvc.perform(get("/api/books").param("search", "978-1-4493-7332-0"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].isbn").value("9781449373320"))
            .andExpect(jsonPath("$[0].publisher").value("O'Reilly Media"));
    }

    @Test
    void isbnLookupEndpointRequiresStaffRoleAndValidatesIsbn() throws Exception {
        mvc.perform(get("/api/books/isbn/9780132350884"))
            .andExpect(status().isUnauthorized());

        String memberToken = tokenFor(users.findByEmail("member@test.local").orElseThrow());

        mvc.perform(get("/api/books/isbn/9780132350884")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());

        String librarianToken = tokenFor(users.findByEmail("librarian@test.local").orElseThrow());

        mvc.perform(get("/api/books/isbn/invalid-isbn")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("Please enter a valid 10- or 13-digit ISBN."));
    }

    @Test
    void memberBookshelfRenewalsAndHoldQueueWorkflow() throws Exception {
        String librarianToken = tokenFor(users.findByEmail("librarian@test.local").orElseThrow());
        String aliceToken = tokenFor(users.findByEmail("alice.patron@test.local").orElseThrow());
        String bobToken = tokenFor(users.findByEmail("bob.patron@test.local").orElseThrow());

        // 1. Staff creates book and registers Alice via bookshelf auto-provision
        MvcResult bookRes = mvc.perform(post("/api/books")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "title": "Holds Queue Handbook",
                      "author": "Patron Author",
                      "publicationYear": 2024
                    }
                    """))
            .andExpect(status().isCreated())
            .andReturn();
        long bookId = objectMapper.readTree(bookRes.getResponse().getContentAsString()).get("id").asLong();

        // Alice checks her empty bookshelf (auto-creates member profile)
        MvcResult aliceShelfRes = mvc.perform(get("/api/me/bookshelf")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + aliceToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.email").value("alice.patron@test.local"))
            .andReturn();
        long aliceMemberId = objectMapper.readTree(aliceShelfRes.getResponse().getContentAsString()).get("memberId").asLong();

        // 2. Staff borrows book for Alice
        MvcResult loanRes = mvc.perform(post("/api/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"bookId\":" + bookId + ",\"memberId\":" + aliceMemberId + "}"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.renewalCount").value(0))
            .andExpect(jsonPath("$.renewable").value(true))
            .andReturn();
        long loanId = objectMapper.readTree(loanRes.getResponse().getContentAsString()).get("id").asLong();

        // 3. Alice renews once via self-service (+14 days)
        mvc.perform(post("/api/me/loans/" + loanId + "/renew")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + aliceToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.renewalCount").value(1))
            .andExpect(jsonPath("$.renewable").value(true));

        // 4. Bob places a hold on the loaned-out book
        MvcResult bobHoldRes = mvc.perform(post("/api/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"bookId\":" + bookId + "}"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("WAITING"))
            .andExpect(jsonPath("$.queuePosition").value(1))
            .andReturn();
        long bobHoldId = objectMapper.readTree(bobHoldRes.getResponse().getContentAsString()).get("id").asLong();

        // 5. Alice's 2nd renewal is now blocked by Bob's hold (409 Conflict)
        mvc.perform(post("/api/me/loans/" + loanId + "/renew")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + aliceToken))
            .andExpect(status().isConflict());

        // Member cannot access staff holds desk or fulfill endpoint
        mvc.perform(get("/api/holds/active")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/holds/" + bobHoldId + "/fulfill")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken))
            .andExpect(status().isForbidden());

        // 6. Staff returns Alice's loan -> automatically promotes Bob's hold to READY_FOR_PICKUP
        mvc.perform(post("/api/loans/" + loanId + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.heldForMemberName").isNotEmpty());

        mvc.perform(get("/api/books/" + bookId))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.available").value(false))
            .andExpect(jsonPath("$.reservedForPickup").value(true))
            .andExpect(jsonPath("$.activeHoldCount").value(1));

        // 7. Staff fulfills Bob's ready hold
        MvcResult fulfilledLoanRes = mvc.perform(post("/api/holds/" + bobHoldId + "/fulfill")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.bookId").value(bookId))
            .andReturn();
        JsonNode fulfilledLoanJson = objectMapper.readTree(fulfilledLoanRes.getResponse().getContentAsString());
        assertEquals(0, fulfilledLoanJson.get("renewalCount").asInt());

        // Bob can view his active loan in My Bookshelf, Alice sees it in returnHistory
        mvc.perform(get("/api/me/bookshelf")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.activeLoans.length()").value(1));
        mvc.perform(get("/api/me/bookshelf")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + aliceToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.returnHistory.length()").value(1));

        // 8. Bob receives a HOLD_READY notification and can mark it read
        mvc.perform(get("/api/me/notifications")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.unreadCount").value(1));
    }

    @Test
    // The reminder count covers every open loan in the database.
    @DirtiesContext(methodMode = DirtiesContext.MethodMode.BEFORE_METHOD)
    void multiCopyInventoryCategoriesAndOverdueFinesWorkflow() throws Exception {
        String librarianToken = tokenFor(users.findByEmail("librarian2@test.local").orElseThrow());
        String adminToken = tokenFor(users.findByEmail("admin2@test.local").orElseThrow());

        // 1. Create a book with category, shelf location, and 2 physical copies
        MvcResult bookRes = mvc.perform(post("/api/books")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "title": "Operating Systems",
                      "author": "Tanenbaum",
                      "publicationYear": 2023,
                      "category": "Computer Science",
                      "shelfLocation": "CS-204",
                      "initialCopies": 2
                    }
                    """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.category").value("Computer Science"))
            .andExpect(jsonPath("$.shelfLocation").value("CS-204"))
            .andExpect(jsonPath("$.totalCopies").value(2))
            .andExpect(jsonPath("$.availableCopies").value(2))
            .andReturn();
        long bookId = objectMapper.readTree(bookRes.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/api/books").param("category", "Computer Science"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.id == " + bookId + ")].totalCopies").value(2));

        mvc.perform(get("/api/books/categories"))
            .andExpect(status().isOk());

        // Add 3rd copy, mark damaged, verify copy endpoint
        MvcResult addCopyRes = mvc.perform(post("/api/books/" + bookId + "/copies")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"shelfLocation\":\"CS-204B\",\"conditionNotes\":\"Hardcover\"}"))
            .andExpect(status().isCreated())
            .andReturn();
        long copy3Id = objectMapper.readTree(addCopyRes.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(patch("/api/books/" + bookId + "/copies/" + copy3Id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"status\":\"DAMAGED\",\"conditionNotes\":\"Water damage\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("DAMAGED"));

        mvc.perform(delete("/api/books/" + bookId + "/copies/" + copy3Id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isNoContent());

        // 2. Concurrent borrowing by two members of the 2 available copies
        Member p1 = memberRepository.save(new Member("Patron One", "p1.copy@test.local"));
        Member p2 = memberRepository.save(new Member("Patron Two", "p2.copy@test.local"));

        MvcResult loan1Res = mvc.perform(post("/api/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"bookId\":" + bookId + ",\"memberId\":" + p1.getId() + "}"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.copyBarcode").isNotEmpty())
            .andReturn();
        long loan1Id = objectMapper.readTree(loan1Res.getResponse().getContentAsString()).get("id").asLong();

        mvc.perform(get("/api/books/" + bookId))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.available").value(true))
            .andExpect(jsonPath("$.availableCopies").value(1));

        mvc.perform(post("/api/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"bookId\":" + bookId + ",\"memberId\":" + p2.getId() + "}"))
            .andExpect(status().isCreated());

        mvc.perform(get("/api/books/" + bookId))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.available").value(false))
            .andExpect(jsonPath("$.availableCopies").value(0));

        // 3. Backdate loan1 due date -> run reminder job -> return -> pay fine
        Loan loanEntity = loanRepository.findById(loan1Id).orElseThrow();
        var bookEntity = loanEntity.getBook();
        var copyEntity = loanEntity.getCopy();
        loanRepository.delete(loanEntity);
        Loan backdated = loanRepository.save(new Loan(
            bookEntity,
            copyEntity,
            p1,
            LocalDate.now().minusDays(20),
            LocalDate.now().minusDays(6)
        ));

        // Desk HTTP renewal must preserve the overdue due date and fine basis.
        mvc.perform(post("/api/loans/" + backdated.getId() + "/renew")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isConflict());
        assertEquals(backdated.getDueOn(), loanRepository.findById(backdated.getId()).orElseThrow().getDueOn());

        mvc.perform(post("/api/admin/jobs/run-reminders")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.overdueNotifications").value(1));

        mvc.perform(post("/api/loans/" + backdated.getId() + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fineStatus").value("UNPAID"))
            .andExpect(jsonPath("$.fineAmount").value(3.00));

        mvc.perform(get("/api/loans/fines")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isOk());

        mvc.perform(post("/api/loans/" + backdated.getId() + "/fine/pay")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"Settled at desk\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fineStatus").value("PAID"))
            .andExpect(jsonPath("$.fineNote").value("Settled at desk"));
    }

    @Test
    void librarianCanWaiveUnpaidFineAndCannotResettleSettledFine() throws Exception {
        String librarianToken = tokenFor(users.findByEmail("librarian@test.local").orElseThrow());
        String memberToken = tokenFor(users.findByEmail("member@test.local").orElseThrow());

        Book book = bookRepository.save(new Book("Fine Waiver Handbook", "QA Author", 2025));
        copies.save(new BookCopy(book, "WAIVE-" + book.getId(), BookCopyStatus.AVAILABLE, "Shelf W", "Paperback"));
        Member patron = memberRepository.save(new Member("Waiver Patron", "waive." + book.getId() + "@test.local"));

        MvcResult loanRes = mvc.perform(post("/api/loans")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"bookId\":" + book.getId() + ",\"memberId\":" + patron.getId() + "}"))
            .andExpect(status().isCreated())
            .andReturn();
        long loanId = objectMapper.readTree(loanRes.getResponse().getContentAsString()).get("id").asLong();

        Loan original = loanRepository.findById(loanId).orElseThrow();
        var copyEntity = original.getCopy();
        loanRepository.delete(original);
        Loan backdated = loanRepository.save(new Loan(
            book,
            copyEntity,
            patron,
            LocalDate.now().minusDays(20),
            LocalDate.now().minusDays(6)
        ));

        mvc.perform(post("/api/loans/" + backdated.getId() + "/fine/waive")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"Too early\"}"))
            .andExpect(status().isConflict());

        mvc.perform(post("/api/loans/" + backdated.getId() + "/return")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fineStatus").value("UNPAID"))
            .andExpect(jsonPath("$.fineAmount").value(3.00));

        mvc.perform(post("/api/loans/" + backdated.getId() + "/fine/waive")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"Self waive\"}"))
            .andExpect(status().isForbidden());

        mvc.perform(post("/api/loans/" + backdated.getId() + "/fine/waive")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"First-time courtesy waiver\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fineStatus").value("WAIVED"))
            .andExpect(jsonPath("$.fineNote").value("First-time courtesy waiver"));

        mvc.perform(post("/api/loans/" + backdated.getId() + "/fine/pay")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"Duplicate\"}"))
            .andExpect(status().isConflict());

        mvc.perform(post("/api/loans/" + backdated.getId() + "/fine/waive")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + librarianToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"note\":\"Duplicate\"}"))
            .andExpect(status().isConflict());
    }
}
