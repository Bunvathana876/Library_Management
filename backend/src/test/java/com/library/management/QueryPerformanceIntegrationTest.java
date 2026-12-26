package com.library.management;

import com.library.management.model.AppUser;
import com.library.management.model.Book;
import com.library.management.model.BookCopy;
import com.library.management.model.BookCopyStatus;
import com.library.management.model.Hold;
import com.library.management.model.HoldStatus;
import com.library.management.model.Loan;
import com.library.management.model.Member;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import com.library.management.repository.BookCopyRepository;
import com.library.management.repository.BookRepository;
import com.library.management.repository.HoldRepository;
import com.library.management.repository.LoanRepository;
import com.library.management.repository.MemberRepository;
import com.library.management.service.BookService;
import com.library.management.service.BookSuggestionService;
import com.library.management.service.HoldService;
import com.library.management.service.LibraryScheduledJobs;
import com.library.management.service.LoanService;
import com.library.management.service.MemberService;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class QueryPerformanceIntegrationTest extends PostgresIntegrationTest {

    @Autowired EntityManagerFactory emf;
    @Autowired BookRepository books;
    @Autowired BookCopyRepository copies;
    @Autowired MemberRepository members;
    @Autowired AppUserRepository users;
    @Autowired LoanRepository loans;
    @Autowired HoldRepository holds;
    @Autowired BookService bookService;
    @Autowired MemberService memberService;
    @Autowired LoanService loanService;
    @Autowired HoldService holdService;
    @Autowired BookSuggestionService suggestions;
    @Autowired LibraryScheduledJobs scheduledJobs;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;

    @Test
    void listAndDetailEndpointsExecuteBoundedSqlAndReadsDoNotMutateHolds() {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        List<Member> createdMembers = new ArrayList<>();
        List<AppUser> createdUsers = new ArrayList<>();
        List<Book> createdBooks = new ArrayList<>();
        LocalDate today = LocalDate.now();

        try {
            for (int i = 0; i < 6; i++) {
                String email = "perf-" + tag + "-" + i + "@library.test";
                AppUser user = users.save(new AppUser(email, "unused", UserRole.MEMBER));
                createdUsers.add(user);
                Member member = new Member("Perf Reader " + i, email);
                member.linkAccount(user);
                createdMembers.add(members.save(member));

                Book book = new Book(
                    "Perf Title " + tag + " " + i,
                    "Author " + i,
                    2024,
                    null,
                    null,
                    null,
                    i % 2 == 0 ? "  Sci-Fi  " : "History",
                    "S-" + i
                );
                book.markBorrowed();
                book = books.save(book);
                createdBooks.add(book);

                BookCopy copy = copies.save(new BookCopy(book, "PERF-" + tag + "-" + i, BookCopyStatus.LOANED, "S-" + i, null));
                Loan active = new Loan(book, copy, member, today.minusDays(20), today.minusDays(i % 2 == 0 ? 3 : -5));
                loans.save(active);

                Loan settled = new Loan(book, copy, member, today.minusDays(45), today.minusDays(31));
                settled.markReturned(today.minusDays(25));
                settled.assessFine(new BigDecimal("3.00"));
                loans.save(settled);
            }

            // Add waiting holds on multiple books for member 0 and one stale ready hold to verify reads don't mutate
            Member primary = createdMembers.getFirst();
            for (int i = 1; i <= 4; i++) {
                holds.save(new Hold(createdBooks.get(i), primary, Instant.now().minusSeconds(60L * i)));
            }
            Book staleBook = createdBooks.get(5);
            Hold staleReady = new Hold(staleBook, createdMembers.get(1), Instant.now().minusSeconds(500));
            staleReady.markReadyForPickup(Instant.now().minusSeconds(400), today.minusDays(1));
            staleReady = holds.save(staleReady);

            Statistics stats = emf.unwrap(SessionFactory.class).getStatistics();
            boolean prev = stats.isStatisticsEnabled();
            stats.setStatisticsEnabled(true);
            try {
                stats.clear();
                var activeLoans = loanService.getActiveLoans();
                long activeLoanQueries = stats.getPrepareStatementCount();
                assertTrue(activeLoans.size() >= 6);
                assertTrue(activeLoanQueries <= 5, "Expected <= 5 SQL statements for getActiveLoans, got " + activeLoanQueries);

                stats.clear();
                var fineLoans = loanService.getFineLoans();
                long fineLoanQueries = stats.getPrepareStatementCount();
                assertTrue(fineLoans.size() >= 6);
                assertTrue(fineLoanQueries <= 6, "Expected <= 6 SQL statements for getFineLoans, got " + fineLoanQueries);

                stats.clear();
                var allMembers = memberService.getAllMembers();
                long allMemberQueries = stats.getPrepareStatementCount();
                assertTrue(allMembers.size() >= 6);
                assertTrue(allMemberQueries <= 5, "Expected <= 5 SQL statements for getAllMembers, got " + allMemberQueries);

                stats.clear();
                var deskHolds = holdService.getActiveHoldsForDesk();
                long deskHoldQueries = stats.getPrepareStatementCount();
                assertTrue(deskHolds.size() >= 5);
                assertTrue(deskHoldQueries <= 3, "Expected <= 3 SQL statements for getActiveHoldsForDesk, got " + deskHoldQueries);
                assertEquals(
                    HoldStatus.READY_FOR_PICKUP,
                    holds.findById(staleReady.getId()).orElseThrow().getStatus(),
                    "GET /api/holds/active must not mutate expired holds"
                );

                stats.clear();
                var shelf = holdService.getBookshelfForMember(primary.getId());
                long shelfQueries = stats.getPrepareStatementCount();
                assertEquals(4, shelf.activeHolds().size());
                assertTrue(shelfQueries <= 10, "Expected <= 10 SQL statements for getBookshelfForMember, got " + shelfQueries);
                assertEquals(
                    HoldStatus.READY_FOR_PICKUP,
                    holds.findById(staleReady.getId()).orElseThrow().getStatus(),
                    "GET /api/me/bookshelf must not mutate expired holds"
                );

                stats.clear();
                var detail = memberService.getMemberDetail(primary.getId());
                long detailQueries = stats.getPrepareStatementCount();
                assertEquals(4, detail.activeHolds().size());
                assertTrue(detailQueries <= 10, "Expected <= 10 SQL statements for getMemberDetail, got " + detailQueries);

                // Read-only linked member lookup works without locking app_users
                assertEquals(
                    primary.getId(),
                    memberService.findLinkedMemberForEmail(primary.getEmail()).orElseThrow().getId()
                );
            } finally {
                stats.setStatisticsEnabled(prev);
            }

            // SQL category filtering matches case-insensitively and ignores surrounding spaces
            var sciFiOnly = bookService.getAllBooks("Perf Title " + tag, "sci-fi");
            assertEquals(3, sciFiOnly.size());
        } finally {
            transactions.executeWithoutResult(status -> {
                for (Member m : createdMembers) {
                    holds.deleteAllByMemberId(m.getId());
                    loans.deleteAllByMemberId(m.getId());
                }
                books.deleteAllById(createdBooks.stream().map(Book::getId).toList());
                members.deleteAllById(createdMembers.stream().map(Member::getId).toList());
                users.deleteAllById(createdUsers.stream().map(AppUser::getId).toList());
            });
        }
    }

    @Test
    void suggestionAdvisoryLockAndDistributedSchedulerLockWorkOnPostgres() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Member member = members.save(new Member("Suggester " + tag, "sug-" + tag + "@library.test"));

        suggestions.submit(member.getId(), "Advisory Lock Guide " + tag, "PG Author");
        var pending = suggestions.pending().stream()
            .filter(s -> s.title().equals("Advisory Lock Guide " + tag))
            .toList();
        assertEquals(1, pending.size());
        suggestions.dismiss(pending.getFirst().id());
        assertTrue(suggestions.pending().stream().noneMatch(s -> s.title().equals("Advisory Lock Guide " + tag)));

        // Hold the PostgreSQL advisory transaction lock on another connection and verify the scheduled job skips
        CountDownLatch lockHeld = new CountDownLatch(1);
        CountDownLatch releaseLock = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newSingleThreadExecutor()) {
            Future<?> holder = pool.submit(() -> transactions.executeWithoutResult(status -> {
                jdbc.execute("SELECT pg_advisory_xact_lock(hashtextextended('library:hold-expiration', 2))");
                lockHeld.countDown();
                try {
                    assertTrue(releaseLock.await(15, TimeUnit.SECONDS));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));

            assertTrue(lockHeld.await(10, TimeUnit.SECONDS));
            try {
                assertEquals(0, scheduledJobs.runHoldExpirationJob());
            } finally {
                releaseLock.countDown();
            }
            holder.get(15, TimeUnit.SECONDS);
        }
    }
}
