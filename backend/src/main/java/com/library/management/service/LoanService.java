package com.library.management.service;

import com.library.management.config.CirculationPolicyProperties;
import com.library.management.dto.BorrowRequest;
import com.library.management.dto.LoanResponse;
import com.library.management.exception.BookNotFoundException;
import com.library.management.exception.BusinessRuleException;
import com.library.management.exception.ResourceNotFoundException;
import com.library.management.model.Book;
import com.library.management.model.BookCopy;
import com.library.management.model.BookCopyStatus;
import com.library.management.model.FineStatus;
import com.library.management.model.Hold;
import com.library.management.model.HoldStatus;
import com.library.management.model.Loan;
import com.library.management.model.Member;
import com.library.management.repository.BookCopyRepository;
import com.library.management.repository.BookRepository;
import com.library.management.repository.HoldRepository;
import com.library.management.repository.LoanRepository;
import com.library.management.repository.MemberRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.Clock;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

@Service
public class LoanService {

    public static final List<HoldStatus> ACTIVE_HOLD_STATUSES =
        List.of(HoldStatus.WAITING, HoldStatus.READY_FOR_PICKUP);

    private final BookRepository bookRepository;
    private final MemberRepository memberRepository;
    private final LoanRepository loanRepository;
    private final HoldRepository holdRepository;
    private final BookCopyRepository bookCopyRepository;
    private final NotificationService notificationService;
    private final CirculationPolicyProperties policy;
    private final Clock clock;

    public LoanService(
            BookRepository bookRepository,
            MemberRepository memberRepository,
            LoanRepository loanRepository
    ) {
        this(
            bookRepository,
            memberRepository,
            loanRepository,
            null,
            null,
            null,
            CirculationPolicyProperties.defaults()
        );
    }

    public LoanService(
            BookRepository bookRepository,
            MemberRepository memberRepository,
            LoanRepository loanRepository,
            HoldRepository holdRepository
    ) {
        this(
            bookRepository,
            memberRepository,
            loanRepository,
            holdRepository,
            null,
            null,
            CirculationPolicyProperties.defaults()
        );
    }

    public LoanService(
            BookRepository bookRepository,
            MemberRepository memberRepository,
            LoanRepository loanRepository,
            HoldRepository holdRepository,
            BookCopyRepository bookCopyRepository,
            NotificationService notificationService,
            CirculationPolicyProperties policy
    ) {
        this(bookRepository, memberRepository, loanRepository, holdRepository,
            bookCopyRepository, notificationService, policy, Clock.systemDefaultZone());
    }

    @Autowired
    public LoanService(
            BookRepository bookRepository, MemberRepository memberRepository,
            LoanRepository loanRepository, HoldRepository holdRepository,
            BookCopyRepository bookCopyRepository, NotificationService notificationService,
            CirculationPolicyProperties policy, Clock clock
    ) {
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
        this.bookRepository = bookRepository;
        this.memberRepository = memberRepository;
        this.loanRepository = loanRepository;
        this.holdRepository = holdRepository;
        this.bookCopyRepository = bookCopyRepository;
        this.notificationService = notificationService;
        this.policy = policy != null ? policy : CirculationPolicyProperties.defaults();
    }

    @Transactional(isolation = org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public LoanResponse borrow(BorrowRequest request) {
        // Global circulation order: Book -> Member -> Loan/Hold -> Copy.
        // PostgreSQL READ COMMITTED sees the preceding checkout after the member lock waits.
        Book book = bookRepository
            .findByIdForUpdate(request.bookId())
            .orElseThrow(() -> new BookNotFoundException(request.bookId()));

        Member member = memberRepository
            .findByIdForUpdate(request.memberId())
            .orElseThrow(() -> new ResourceNotFoundException("Member", request.memberId()));

        if (!member.isActive()) {
            throw new BusinessRuleException("Member account is deactivated and cannot borrow books");
        }

        LocalDate today = LocalDate.now(clock);
        Instant now = Instant.now(clock);

        long currentActiveCount = member.getId() != null
            ? loanRepository.countByMemberIdAndReturnedOnIsNull(member.getId())
            : 0L;
        if (currentActiveCount >= policy.getMaxActiveLoans()) {
            throw new BusinessRuleException(
                "Borrowing limit reached (" + currentActiveCount + "/" + policy.getMaxActiveLoans() + " active loans)"
            );
        }

        BigDecimal unpaidFines = member.getId() != null
            ? calculateUnpaidFines(member.getId(), today)
            : BigDecimal.ZERO;
        if (unpaidFines.compareTo(policy.getFineBlockThreshold()) >= 0) {
            throw new BusinessRuleException(
                "Borrowing blocked: unpaid fines ($" + unpaidFines.setScale(2, RoundingMode.HALF_UP)
                    + ") reach the $" + policy.getFineBlockThreshold().setScale(2, RoundingMode.HALF_UP) + " limit"
            );
        }

        if (member.getId() != null
                && loanRepository.existsByBookIdAndMemberIdAndReturnedOnIsNull(book.getId(), member.getId())) {
            throw new BusinessRuleException("Member already has an active loan for this title");
        }

        expireStaleReadyHoldsForBook(book, today, now);

        BookCopy assignedCopy = null;
        List<BookCopy> allCopies = bookCopyRepository != null && book.getId() != null
            ? bookCopyRepository.findAllByBookIdOrderByIdAsc(book.getId())
            : List.of();

        Optional<Hold> memberReadyHold = findMemberReadyHold(book.getId(), member.getId());

        if (memberReadyHold.isPresent()) {
            Hold readyHold = memberReadyHold.get();
            assignedCopy = readyHold.getCopy();
            if (assignedCopy == null && !allCopies.isEmpty()) {
                assignedCopy = allCopies.stream()
                    .filter(c -> c.getStatus() == BookCopyStatus.ON_HOLD || c.getStatus() == BookCopyStatus.AVAILABLE)
                    .findFirst()
                    .orElse(null);
            }
            if (assignedCopy != null && request.copyId() != null && !request.copyId().equals(assignedCopy.getId())) {
                throw new BusinessRuleException(
                    "Pickup hold must be checked out using reserved copy " + assignedCopy.getBarcode()
                );
            }
            readyHold.markFulfilled(now);
            holdRepository.save(readyHold);
        } else if (!allCopies.isEmpty()) {
            if (request.copyId() != null) {
                BookCopy requested = bookCopyRepository
                    .findByIdAndBookIdForUpdate(request.copyId(), book.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Book copy", request.copyId()));
                if (!requested.getBook().getId().equals(book.getId())) {
                    throw new BusinessRuleException("Selected copy does not belong to this book title");
                }
                if (requested.getStatus() != BookCopyStatus.AVAILABLE) {
                    throw new BusinessRuleException(
                        "Copy " + requested.getBarcode() + " is currently " + requested.getStatus().name()
                    );
                }
                assignedCopy = requested;
            } else {
                assignedCopy = allCopies.stream()
                    .filter(c -> c.getStatus() == BookCopyStatus.AVAILABLE)
                    .findFirst()
                    .orElse(null);
                if (assignedCopy == null) {
                    throwUnavailableOrReservedException(book);
                }
            }
        } else {
            // Single-copy legacy path (unit tests without BookCopy rows)
            Optional<Hold> anyReady = holdRepository != null
                ? holdRepository.findFirstByBookIdAndStatusOrderByPlacedAtAscIdAsc(book.getId(), HoldStatus.READY_FOR_PICKUP)
                : Optional.empty();
            if (anyReady.isPresent()) {
                Hold otherReady = anyReady.get();
                if (!otherReady.getMember().getId().equals(member.getId())) {
                    throw new BusinessRuleException(
                        "This book is currently reserved for another member at the circulation desk"
                    );
                }
                otherReady.markFulfilled(now);
                holdRepository.save(otherReady);
            } else if (!book.isAvailable()) {
                throw new BusinessRuleException("This book is currently unavailable");
            }
        }

        if (assignedCopy != null) {
            assignedCopy.setStatus(BookCopyStatus.LOANED);
            bookCopyRepository.save(assignedCopy);
            syncBookAvailabilityFromCopies(book, bookCopyRepository.findAllByBookIdOrderByIdAsc(book.getId()));
        } else {
            book.markBorrowed();
        }
        bookRepository.save(book);

        Loan loan = new Loan(
            book,
            assignedCopy,
            member,
            today,
            today.plusDays(14)
        );
        Loan savedLoan = loanRepository.save(loan);

        boolean hasActiveHold = hasActiveHoldOnBook(book.getId());
        boolean memberFineBlocked = isFineBlocked(member.getId(), today);
        return toResponse(savedLoan, hasActiveHold, null, policy.getDailyFineRate(), memberFineBlocked);
    }

    @Transactional
    public LoanResponse returnBook(Long loanId) {
        lockLoanBook(loanId);
        Loan loan = loanRepository
            .findByIdForUpdate(loanId)
            .orElseThrow(() -> new ResourceNotFoundException("Loan", loanId));

        if (loan.getReturnedOn() != null) {
            throw new BusinessRuleException("This loan has already been returned");
        }

        Book book = bookRepository
            .findByIdForUpdate(loan.getBook().getId())
            .orElseThrow(() -> new BookNotFoundException(loan.getBook().getId()));

        LocalDate today = LocalDate.now(clock);
        Instant now = Instant.now(clock);
        loan.markReturned(today);

        BigDecimal assessedFine = calculateAccruedFine(loan, today);
        loan.assessFine(assessedFine);

        BookCopy copy = loan.getCopy() != null && bookCopyRepository != null
            ? bookCopyRepository.findByIdForUpdate(loan.getCopy().getId()).orElse(loan.getCopy())
            : null;

        String heldForMemberName = null;
        if (holdRepository != null) {
            Optional<Hold> nextWaitingOpt = nextActiveWaiting(book);
            if (nextWaitingOpt.isPresent()) {
                Hold nextHold = nextWaitingOpt.get();
                nextHold.markReadyForPickup(now, today.plusDays(Hold.PICKUP_WINDOW_DAYS));
                if (copy != null) {
                    copy.setStatus(BookCopyStatus.ON_HOLD);
                    bookCopyRepository.save(copy);
                    nextHold.setCopy(copy);
                } else {
                    book.markBorrowed();
                }
                holdRepository.save(nextHold);
                heldForMemberName = nextHold.getMember().getFullName();
                if (notificationService != null) {
                    notificationService.notifyHoldReady(nextHold);
                }
            } else {
                if (copy != null) {
                    copy.setStatus(BookCopyStatus.AVAILABLE);
                    bookCopyRepository.save(copy);
                } else {
                    book.markReturned();
                }
            }
        } else {
            if (copy != null) {
                copy.setStatus(BookCopyStatus.AVAILABLE);
                bookCopyRepository.save(copy);
            } else {
                book.markReturned();
            }
        }

        if (copy != null && bookCopyRepository != null) {
            syncBookAvailabilityFromCopies(book, bookCopyRepository.findAllByBookIdOrderByIdAsc(book.getId()));
        }

        bookRepository.save(book);
        Loan savedLoan = loanRepository.save(loan);

        if (assessedFine.compareTo(BigDecimal.ZERO) > 0 && notificationService != null) {
            notificationService.notifyFineAssessed(savedLoan);
        }

        boolean hasActiveHold = hasActiveHoldOnBook(book.getId());
        boolean memberFineBlocked = isFineBlocked(savedLoan.getMember().getId(), today);
        return toResponse(
            savedLoan,
            hasActiveHold,
            heldForMemberName,
            policy.getDailyFineRate(),
            memberFineBlocked
        );
    }

    @Transactional
    public LoanResponse renewLoan(Long loanId) {
        lockLoanBook(loanId);
        Loan loan = loanRepository
            .findByIdForUpdate(loanId)
            .orElseThrow(() -> new ResourceNotFoundException("Loan", loanId));

        return performRenewal(loan);
    }

    @Transactional
    public LoanResponse renewOwnLoan(Long loanId, String memberEmail) {
        lockLoanBook(loanId);
        Loan loan = loanRepository
            .findByIdForUpdate(loanId)
            .orElseThrow(() -> new ResourceNotFoundException("Loan", loanId));

        if (!loan.getMember().belongsToAccount(memberEmail)) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "You can only renew your own loans"
            );
        }

        return performRenewal(loan);
    }

    private void lockLoanBook(Long loanId) {
        Long bookId = loanRepository.findBookIdById(loanId)
            .orElseThrow(() -> new ResourceNotFoundException("Loan", loanId));
        bookRepository.findByIdForUpdate(bookId)
            .orElseThrow(() -> new BookNotFoundException(bookId));
    }

    private LoanResponse performRenewal(Loan loan) {
        Book book = bookRepository
            .findByIdForUpdate(loan.getBook().getId())
            .orElseThrow(() -> new BookNotFoundException(loan.getBook().getId()));

        LocalDate today = LocalDate.now(clock);
        boolean fineBlocked = isFineBlocked(loan.getMember().getId(), today);
        String reason = loan.renewalDisabledReason(today, hasActiveHoldOnBook(book.getId()), fineBlocked);
        if (reason != null) throw new BusinessRuleException(reason);

        loan.renew(today);
        Loan saved = loanRepository.save(loan);
        return toResponse(saved, false, null, policy.getDailyFineRate(), false);
    }

    @Transactional(readOnly = true)
    public LoanResponse getLoan(Long id) {
        Loan loan = loanRepository.findById(id)
            .orElseThrow(() -> new ResourceNotFoundException("Loan", id));

        boolean hasActiveHold = hasActiveHoldOnBook(loan.getBook().getId());
        boolean fineBlocked = loan.getMember() != null && isFineBlocked(loan.getMember().getId(), LocalDate.now(clock));
        return toResponse(loan, hasActiveHold, null, policy.getDailyFineRate(), fineBlocked);
    }

    @Transactional(readOnly = true)
    public List<LoanResponse> getActiveLoans() {
        LocalDate today = LocalDate.now(clock);
        List<Loan> active = loanRepository.findAllByReturnedOnIsNullOrderByDueOnAsc();
        Set<Long> booksWithHolds = findBooksWithActiveHolds(active);
        Map<Long, Boolean> blockedCache = computeBlockedMap(active, active, today);
        return active.stream()
            .map(loan -> toResponse(
                loan,
                booksWithHolds.contains(loan.getBook().getId()),
                null,
                policy.getDailyFineRate(),
                blockedCache.getOrDefault(loan.getMember().getId(), false)
            ))
            .toList();
    }

    @Transactional(readOnly = true)
    public List<LoanResponse> getOverdueLoans() {
        LocalDate today = LocalDate.now(clock);
        List<Loan> overdue = loanRepository.findAllByReturnedOnIsNullAndDueOnBeforeOrderByDueOnAsc(today);
        Set<Long> booksWithHolds = findBooksWithActiveHolds(overdue);
        Map<Long, Boolean> blockedCache = computeBlockedMap(overdue, overdue, today);
        return overdue.stream()
            .map(loan -> toResponse(
                loan,
                booksWithHolds.contains(loan.getBook().getId()),
                null,
                policy.getDailyFineRate(),
                blockedCache.getOrDefault(loan.getMember().getId(), false)
            ))
            .toList();
    }

    @Transactional(readOnly = true)
    public List<LoanResponse> getFineLoans() {
        LocalDate today = LocalDate.now(clock);

        List<Loan> settledOrUnpaidReturned = loanRepository.findAllByFineStatusNotOrderByIdDesc(FineStatus.NONE);
        List<Loan> activeOverdue = loanRepository.findAllByReturnedOnIsNullAndDueOnBeforeOrderByDueOnAsc(today);

        java.util.LinkedHashMap<Long, Loan> combined = new java.util.LinkedHashMap<>();
        for (Loan l : activeOverdue) {
            combined.put(l.getId(), l);
        }
        for (Loan l : settledOrUnpaidReturned) {
            combined.putIfAbsent(l.getId(), l);
        }

        Collection<Loan> allLoans = combined.values();
        Set<Long> booksWithHolds = findBooksWithActiveHolds(allLoans);
        Map<Long, Boolean> blockedCache = computeBlockedMap(allLoans, activeOverdue, today);

        return allLoans.stream()
            .map(loan -> toResponse(
                loan,
                booksWithHolds.contains(loan.getBook().getId()),
                null,
                policy.getDailyFineRate(),
                blockedCache.getOrDefault(loan.getMember().getId(), false)
            ))
            .toList();
    }

    @Transactional
    public LoanResponse payFine(Long loanId, String note) {
        return settleFine(loanId, true, note);
    }

    @Transactional
    public LoanResponse waiveFine(Long loanId, String note) {
        return settleFine(loanId, false, note);
    }

    private LoanResponse settleFine(Long loanId, boolean paid, String note) {
        lockLoanBook(loanId);
        Loan loan = loanRepository
            .findByIdForUpdate(loanId)
            .orElseThrow(() -> new ResourceNotFoundException("Loan", loanId));

        if (loan.getReturnedOn() == null) {
            throw new BusinessRuleException("Return the overdue book first before settling its fine");
        }
        if (loan.getFineStatus() != FineStatus.UNPAID || loan.getFineAmount().compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessRuleException("This loan does not have an unpaid fine");
        }

        if (paid) {
            loan.markFinePaid(Instant.now(clock), note);
        } else {
            loan.markFineWaived(Instant.now(clock), note);
        }

        Loan saved = loanRepository.save(loan);
        boolean hasHold = hasActiveHoldOnBook(saved.getBook().getId());
        boolean fineBlocked = isFineBlocked(saved.getMember().getId(), LocalDate.now(clock));
        return toResponse(saved, hasHold, null, policy.getDailyFineRate(), fineBlocked);
    }

    @Transactional(readOnly = true)
    public BigDecimal calculateUnpaidFines(Long memberId, LocalDate today) {
        if (memberId == null) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        BigDecimal total = BigDecimal.ZERO;
        List<Loan> unpaidReturned = loanRepository.findAllByMemberIdAndFineStatus(memberId, FineStatus.UNPAID);
        for (Loan l : unpaidReturned) {
            if (l.getFineAmount() != null) {
                total = total.add(l.getFineAmount());
            }
        }
        List<Loan> activeLoans = loanRepository.findAllByMemberIdAndReturnedOnIsNullOrderByDueOnAsc(memberId);
        for (Loan l : activeLoans) {
            if (l.getDueOn() != null && l.getDueOn().isBefore(today)) {
                total = total.add(calculateAccruedFine(l, today));
            }
        }
        return total.setScale(2, RoundingMode.HALF_UP);
    }

    @Transactional(readOnly = true)
    public Map<Long, BigDecimal> calculateUnpaidFinesByMemberIds(
            Collection<Long> memberIds,
            LocalDate today,
            List<Loan> preloadedActiveLoans
    ) {
        if (memberIds == null || memberIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, BigDecimal> totals = new HashMap<>();
        for (Long id : memberIds) {
            if (id != null) {
                totals.put(id, BigDecimal.ZERO);
            }
        }
        if (totals.isEmpty()) {
            return Map.of();
        }
        for (Object[] row : loanRepository.sumFineAmountByMemberIdsAndFineStatus(totals.keySet(), FineStatus.UNPAID)) {
            if (row != null && row.length >= 2 && row[0] instanceof Long memberId && row[1] instanceof BigDecimal sum) {
                totals.merge(memberId, sum, BigDecimal::add);
            }
        }
        List<Loan> activeLoans = preloadedActiveLoans != null
            ? preloadedActiveLoans
            : loanRepository.findAllByMemberIdInAndReturnedOnIsNull(totals.keySet());
        for (Loan loan : activeLoans) {
            if (loan.getMember() == null || loan.getMember().getId() == null) continue;
            Long memberId = loan.getMember().getId();
            if (!totals.containsKey(memberId)) continue;
            if (loan.getDueOn() != null && loan.getDueOn().isBefore(today)) {
                totals.merge(memberId, calculateAccruedFine(loan, today), BigDecimal::add);
            }
        }
        totals.replaceAll((id, amt) -> amt.setScale(2, RoundingMode.HALF_UP));
        return totals;
    }

    public boolean isFineBlocked(Long memberId, LocalDate today) {
        if (memberId == null) {
            return false;
        }
        return calculateUnpaidFines(memberId, today).compareTo(policy.getFineBlockThreshold()) >= 0;
    }

    public BigDecimal calculateAccruedFine(Loan loan, LocalDate referenceDate) {
        if (loan == null || loan.getDueOn() == null || referenceDate == null || !loan.getDueOn().isBefore(referenceDate)) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        long overdueDays = ChronoUnit.DAYS.between(loan.getDueOn(), referenceDate);
        return policy.getDailyFineRate()
            .multiply(BigDecimal.valueOf(Math.max(0, overdueDays)))
            .setScale(2, RoundingMode.HALF_UP);
    }

    public CirculationPolicyProperties getPolicy() {
        return policy;
    }

    private LoanResponse toResponse(Loan loan, boolean hasHold, String heldFor,
            BigDecimal rate, boolean fineBlocked) {
        return LoanResponse.from(loan, hasHold, heldFor, rate, fineBlocked, LocalDate.now(clock));
    }

    private Optional<Hold> findMemberReadyHold(Long bookId, Long memberId) {
        if (holdRepository == null || bookId == null || memberId == null) {
            return Optional.empty();
        }
        List<Hold> matches = holdRepository.findAllByBookIdAndMemberIdAndStatusOrderByPlacedAtAscIdAsc(
            bookId,
            memberId,
            HoldStatus.READY_FOR_PICKUP
        );
        return matches.isEmpty() ? Optional.empty() : Optional.of(matches.get(0));
    }

    private Optional<Hold> nextActiveWaiting(Book book) {
        for (Hold candidate : holdRepository.findAllByBookIdAndStatusOrderByPlacedAtAscIdAsc(
                book.getId(), HoldStatus.WAITING)) {
            Member member = memberRepository.findByIdForUpdate(candidate.getMember().getId()).orElse(null);
            if (member != null && member.isActive()) return Optional.of(candidate);
            candidate.markCancelled(Instant.now(clock));
            holdRepository.save(candidate);
        }
        return Optional.empty();
    }

    private void expireStaleReadyHoldsForBook(Book book, LocalDate today, Instant now) {
        if (holdRepository == null || book.getId() == null) {
            return;
        }
        List<Hold> readyHolds = holdRepository.findAllByBookIdAndStatusOrderByPlacedAtAscIdAsc(
            book.getId(),
            HoldStatus.READY_FOR_PICKUP
        );
        for (Hold ready : readyHolds) {
            if (ready.getExpiresOn() != null && ready.getExpiresOn().isBefore(today)) {
                ready.markExpired();
                BookCopy freedCopy = ready.getCopy();
                holdRepository.save(ready);
                if (notificationService != null) {
                    notificationService.notifyHoldExpired(ready);
                }

                Optional<Hold> nextWaiting = nextActiveWaiting(book);
                if (nextWaiting.isPresent()) {
                    Hold promoted = nextWaiting.get();
                    promoted.markReadyForPickup(now, today.plusDays(Hold.PICKUP_WINDOW_DAYS));
                    if (freedCopy != null) {
                        promoted.setCopy(freedCopy);
                    }
                    holdRepository.save(promoted);
                    if (notificationService != null) {
                        notificationService.notifyHoldReady(promoted);
                    }
                } else if (freedCopy != null && bookCopyRepository != null) {
                    freedCopy.setStatus(BookCopyStatus.AVAILABLE);
                    bookCopyRepository.save(freedCopy);
                    syncBookAvailabilityFromCopies(book, bookCopyRepository.findAllByBookIdOrderByIdAsc(book.getId()));
                } else if (!loanRepository.existsByBookIdAndReturnedOnIsNull(book.getId())) {
                    book.markReturned();
                }
            }
        }
    }

    private void throwUnavailableOrReservedException(Book book) {
        if (holdRepository != null && book.getId() != null) {
            Optional<Hold> otherReady = holdRepository.findFirstByBookIdAndStatusOrderByPlacedAtAscIdAsc(
                book.getId(),
                HoldStatus.READY_FOR_PICKUP
            );
            if (otherReady.isPresent()) {
                throw new BusinessRuleException(
                    "This book is currently reserved for another member at the circulation desk"
                );
            }
        }
        throw new BusinessRuleException("This book is currently unavailable");
    }

    private void syncBookAvailabilityFromCopies(Book book, List<BookCopy> copies) {
        if (copies == null || copies.isEmpty()) {
            return;
        }
        boolean anyAvail = copies.stream().anyMatch(c -> c.getStatus() == BookCopyStatus.AVAILABLE);
        book.setAvailable(anyAvail);
    }

    private Map<Long, Boolean> computeBlockedMap(Collection<Loan> loans, List<Loan> activeOverdueLoans, LocalDate today) {
        List<Long> memberIds = loans.stream()
            .map(Loan::getMember)
            .filter(Objects::nonNull)
            .map(Member::getId)
            .filter(Objects::nonNull)
            .distinct()
            .toList();
        if (memberIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, BigDecimal> unpaidTotals = calculateUnpaidFinesByMemberIds(memberIds, today, activeOverdueLoans);
        BigDecimal threshold = policy.getFineBlockThreshold();
        Map<Long, Boolean> map = new HashMap<>();
        for (Long memberId : memberIds) {
            BigDecimal unpaid = unpaidTotals.getOrDefault(memberId, BigDecimal.ZERO);
            map.put(memberId, unpaid.compareTo(threshold) >= 0);
        }
        return map;
    }

    private boolean hasActiveHoldOnBook(Long bookId) {
        if (holdRepository == null || bookId == null) {
            return false;
        }
        return holdRepository.existsByBookIdAndStatusIn(bookId, ACTIVE_HOLD_STATUSES);
    }

    private Set<Long> findBooksWithActiveHolds(Collection<Loan> loans) {
        if (holdRepository == null || loans == null || loans.isEmpty()) {
            return Set.of();
        }
        List<Long> bookIds = loans.stream()
            .map(Loan::getBook)
            .filter(Objects::nonNull)
            .map(Book::getId)
            .filter(Objects::nonNull)
            .distinct()
            .toList();
        if (bookIds.isEmpty()) {
            return Set.of();
        }
        return holdRepository.findBookIdsByBookIdInAndStatusIn(bookIds, ACTIVE_HOLD_STATUSES);
    }
}
