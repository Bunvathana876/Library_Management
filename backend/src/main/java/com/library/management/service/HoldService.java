package com.library.management.service;

import com.library.management.config.CirculationPolicyProperties;
import com.library.management.dto.BorrowRequest;
import com.library.management.dto.HoldResponse;
import com.library.management.dto.LoanResponse;
import com.library.management.dto.MemberBookshelfResponse;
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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;

@Service
public class HoldService {

    public static final List<HoldStatus> ACTIVE_STATUSES =
        List.of(HoldStatus.WAITING, HoldStatus.READY_FOR_PICKUP);

    public static final List<HoldStatus> PAST_STATUSES =
        List.of(HoldStatus.FULFILLED, HoldStatus.CANCELLED, HoldStatus.EXPIRED);

    private final HoldRepository holdRepository;
    private final BookRepository bookRepository;
    private final MemberRepository memberRepository;
    private final LoanRepository loanRepository;
    private final MemberService memberService;
    private final LoanService loanService;
    private final BookCopyRepository bookCopyRepository;
    private final NotificationService notificationService;
    private final CirculationPolicyProperties policy;
    private final Clock clock;

    public HoldService(
            HoldRepository holdRepository,
            BookRepository bookRepository,
            MemberRepository memberRepository,
            LoanRepository loanRepository,
            MemberService memberService,
            LoanService loanService
    ) {
        this(
            holdRepository,
            bookRepository,
            memberRepository,
            loanRepository,
            memberService,
            loanService,
            null,
            null,
            CirculationPolicyProperties.defaults()
        );
    }

    public HoldService(
            HoldRepository holdRepository,
            BookRepository bookRepository,
            MemberRepository memberRepository,
            LoanRepository loanRepository,
            MemberService memberService,
            LoanService loanService,
            BookCopyRepository bookCopyRepository,
            NotificationService notificationService,
            CirculationPolicyProperties policy
    ) {
        this(holdRepository, bookRepository, memberRepository, loanRepository, memberService,
                loanService, bookCopyRepository, notificationService, policy, Clock.systemDefaultZone());
    }

    @Autowired
    public HoldService(HoldRepository holdRepository, BookRepository bookRepository,
            MemberRepository memberRepository, LoanRepository loanRepository,
            MemberService memberService, LoanService loanService,
            BookCopyRepository bookCopyRepository, NotificationService notificationService,
            CirculationPolicyProperties policy, Clock clock) {
        this.holdRepository = holdRepository;
        this.bookRepository = bookRepository;
        this.memberRepository = memberRepository;
        this.loanRepository = loanRepository;
        this.memberService = memberService;
        this.loanService = loanService;
        this.bookCopyRepository = bookCopyRepository;
        this.notificationService = notificationService;
        this.policy = policy != null ? policy : CirculationPolicyProperties.defaults();
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    @Transactional
    public HoldResponse placeHold(
            Long bookId,
            Long requestedMemberId,
            String actorEmail,
            boolean isStaff
    ) {
        Long memberId;
        if (isStaff && requestedMemberId != null) {
            memberId = requestedMemberId;
        } else {
            memberId = memberService.ensureMemberForEmail(actorEmail, null).getId();
        }

        Book book = bookRepository
            .findByIdForUpdate(bookId)
            .orElseThrow(() -> new BookNotFoundException(bookId));

        Member member = memberRepository.findByIdForUpdate(memberId)
            .orElseThrow(() -> new ResourceNotFoundException("Member", memberId));

        expireReadyHoldsForBook(book, LocalDate.now(clock), Instant.now(clock));

        if (!member.isActive()) {
            throw new BusinessRuleException("Deactivated member accounts cannot place holds");
        }

        List<BookCopy> copies = bookCopyRepository != null && book.getId() != null
            ? bookCopyRepository.findAllByBookIdOrderByIdAsc(book.getId())
            : List.of();

        if (!copies.isEmpty()) {
            boolean anyAvailable = copies.stream().anyMatch(c -> c.getStatus() == BookCopyStatus.AVAILABLE);
            if (anyAvailable) {
                throw new BusinessRuleException(
                    "This book is currently available on the shelf and can be borrowed directly"
                );
            }
            boolean anyCirculating = copies.stream()
                .anyMatch(c -> c.getStatus() == BookCopyStatus.LOANED || c.getStatus() == BookCopyStatus.ON_HOLD);
            if (!anyCirculating) {
                throw new BusinessRuleException(
                    "No circulating copies exist for this title (copies are damaged or lost)"
                );
            }
        } else {
            boolean bookHasActiveHold = holdRepository.existsByBookIdAndStatusIn(book.getId(), ACTIVE_STATUSES);
            if (book.isAvailable() && !bookHasActiveHold) {
                throw new BusinessRuleException(
                    "This book is currently available on the shelf and can be borrowed directly"
                );
            }
        }

        if (loanRepository.existsByBookIdAndMemberIdAndReturnedOnIsNull(book.getId(), member.getId())) {
            throw new BusinessRuleException("You already have this book checked out");
        }

        if (holdRepository.existsByBookIdAndMemberIdAndStatusIn(book.getId(), member.getId(), ACTIVE_STATUSES)) {
            throw new BusinessRuleException("You already have an active hold for this book");
        }

        Hold saved = holdRepository.save(new Hold(book, member, Instant.now(clock)));
        int queuePosition = computeQueuePosition(book.getId(), saved.getId());
        return HoldResponse.from(saved, queuePosition);
    }

    @Transactional
    public HoldResponse cancelHold(Long holdId, String actorEmail, boolean isStaff) {
        lockHoldBook(holdId);
        Hold hold = holdRepository
            .findByIdForUpdate(holdId)
            .orElseThrow(() -> new ResourceNotFoundException("Hold", holdId));

        if (!isStaff && !hold.getMember().belongsToAccount(actorEmail)) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "You can only cancel your own holds"
            );
        }

        if (!hold.isActive()) {
            throw new BusinessRuleException("This hold is no longer active");
        }

        Book book = bookRepository
            .findByIdForUpdate(hold.getBook().getId())
            .orElseThrow(() -> new BookNotFoundException(hold.getBook().getId()));

        boolean wasReady = hold.getStatus() == HoldStatus.READY_FOR_PICKUP;
        BookCopy releasedCopy = hold.getCopy();
        hold.markCancelled(Instant.now(clock));
        Hold saved = holdRepository.save(hold);

        if (wasReady) {
            promoteNextWaitingOrReleaseCopy(book, releasedCopy, LocalDate.now(clock), Instant.now(clock));
        }

        return HoldResponse.from(saved, 0);
    }

    @Transactional
    public LoanResponse fulfillReadyHold(Long holdId) {
        lockHoldBook(holdId);
        Hold hold = holdRepository
            .findById(holdId)
            .orElseThrow(() -> new ResourceNotFoundException("Hold", holdId));

        if (hold.getStatus() != HoldStatus.READY_FOR_PICKUP) {
            throw new BusinessRuleException(
                "Only holds that are ready for pickup can be fulfilled"
            );
        }

        Long copyId = hold.getCopy() != null ? hold.getCopy().getId() : null;
        return loanService.borrow(new BorrowRequest(hold.getBook().getId(), hold.getMember().getId(), copyId));
    }

    @Transactional(readOnly = true)
    public List<HoldResponse> getActiveHoldsForDesk() {
        List<Hold> active = holdRepository.findAllByStatusInOrderByPlacedAtAscIdAsc(ACTIVE_STATUSES);
        Map<Long, Integer> queueCounters = new HashMap<>();
        Map<Long, Integer> positionByHoldId = new HashMap<>();

        for (Hold hold : active) {
            if (hold.getStatus() == HoldStatus.WAITING) {
                Long bookId = hold.getBook().getId();
                int nextPos = queueCounters.getOrDefault(bookId, 0) + 1;
                queueCounters.put(bookId, nextPos);
                positionByHoldId.put(hold.getId(), nextPos);
            } else {
                positionByHoldId.put(hold.getId(), 0);
            }
        }

        return active.stream()
            .sorted(
                Comparator
                    .comparingInt((Hold h) -> h.getStatus() == HoldStatus.READY_FOR_PICKUP ? 0 : 1)
                    .thenComparing(Hold::getPlacedAt)
                    .thenComparing(Hold::getId)
            )
            .map(hold -> HoldResponse.from(hold, positionByHoldId.getOrDefault(hold.getId(), 0)))
            .toList();
    }

    @Transactional(readOnly = true)
    public MemberBookshelfResponse getBookshelfForMember(Long memberId) {
        Member member = memberRepository.findById(memberId)
            .orElseThrow(() -> new ResourceNotFoundException("Member", memberId));
        return buildBookshelf(member);
    }

    @Transactional
    public MemberBookshelfResponse getBookshelf(String userEmail, boolean autoProvisionMember) {
        Member member = autoProvisionMember
            ? memberService.findLinkedMemberForEmail(userEmail)
                .orElseGet(() -> memberService.ensureMemberForEmail(userEmail, null))
            : memberService.findByEmail(userEmail)
                .orElseThrow(() -> new ResourceNotFoundException("No member profile found for " + userEmail));

        return buildBookshelf(member);
    }

    private MemberBookshelfResponse buildBookshelf(Member member) {
        LocalDate today = LocalDate.now(clock);
        List<Loan> activeLoanEntities = loanRepository.findAllByMemberIdAndReturnedOnIsNullOrderByDueOnAsc(member.getId());
        List<Loan> returnedEntities = loanRepository.findAllByMemberIdAndReturnedOnIsNotNullOrderByReturnedOnDescIdDesc(member.getId());
        List<Loan> fineEntities = loanRepository.findAllByMemberIdAndFineStatusNotOrderByIdDesc(member.getId(), FineStatus.NONE);
        List<Hold> activeHoldEntities = holdRepository.findAllByMemberIdAndStatusInOrderByPlacedAtDescIdDesc(member.getId(), ACTIVE_STATUSES);
        List<Hold> pastHoldEntities = holdRepository.findAllByMemberIdAndStatusInOrderByPlacedAtDescIdDesc(member.getId(), PAST_STATUSES);

        Map<Long, BigDecimal> unpaidMap = loanService.calculateUnpaidFinesByMemberIds(
            List.of(member.getId()),
            today,
            activeLoanEntities
        );
        BigDecimal unpaidFinesTotal = unpaidMap != null
            ? unpaidMap.getOrDefault(member.getId(), BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP))
            : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        boolean fineBlocked = unpaidFinesTotal.compareTo(policy.getFineBlockThreshold()) >= 0;
        boolean limitReached = activeLoanEntities.size() >= policy.getMaxActiveLoans();
        boolean borrowingBlocked = !member.isActive() || fineBlocked || limitReached;

        String blockReason = null;
        if (!member.isActive()) {
            blockReason = "Account deactivated by staff";
        } else if (fineBlocked) {
            blockReason = "Unpaid fines ($" + unpaidFinesTotal.setScale(2, RoundingMode.HALF_UP)
                + ") reached the $" + policy.getFineBlockThreshold().setScale(2, RoundingMode.HALF_UP) + " block threshold";
        } else if (limitReached) {
            blockReason = "Maximum active loan limit (" + policy.getMaxActiveLoans() + ") reached";
        }

        List<Long> loanBookIds = Stream.of(activeLoanEntities, returnedEntities, fineEntities)
            .flatMap(List::stream)
            .map(Loan::getBook)
            .filter(Objects::nonNull)
            .map(Book::getId)
            .filter(Objects::nonNull)
            .distinct()
            .toList();
        Set<Long> booksWithActiveHolds = loanBookIds.isEmpty()
            ? Set.of()
            : holdRepository.findBookIdsByBookIdInAndStatusIn(loanBookIds, ACTIVE_STATUSES);
        BigDecimal dailyRate = policy.getDailyFineRate();

        List<LoanResponse> activeLoans = activeLoanEntities.stream()
            .map(loan -> LoanResponse.from(loan, booksWithActiveHolds.contains(loan.getBook().getId()), null, dailyRate, fineBlocked, today))
            .toList();

        List<LoanResponse> returnHistory = returnedEntities.stream()
            .map(loan -> LoanResponse.from(loan, booksWithActiveHolds.contains(loan.getBook().getId()), null, dailyRate, fineBlocked, today))
            .toList();

        java.util.LinkedHashMap<Long, LoanResponse> fineMap = new java.util.LinkedHashMap<>();
        for (LoanResponse active : activeLoans) {
            if (active.fineStatus() == FineStatus.UNPAID) {
                fineMap.put(active.id(), active);
            }
        }
        for (Loan settled : fineEntities) {
            fineMap.putIfAbsent(
                settled.getId(),
                LoanResponse.from(settled, booksWithActiveHolds.contains(settled.getBook().getId()), null, dailyRate, fineBlocked, today)
            );
        }

        Map<Long, Integer> queuePositions = computeQueuePositions(activeHoldEntities);
        List<HoldResponse> activeHolds = new ArrayList<>();
        for (Hold hold : activeHoldEntities) {
            int pos = hold.getStatus() == HoldStatus.WAITING
                ? queuePositions.getOrDefault(hold.getId(), 0)
                : 0;
            activeHolds.add(HoldResponse.from(hold, pos));
        }

        List<HoldResponse> pastHolds = pastHoldEntities.stream()
            .map(hold -> HoldResponse.from(hold, 0))
            .toList();

        return new MemberBookshelfResponse(
            member.getId(),
            member.getFullName(),
            member.getEmail(),
            member.isActive(),
            policy.getMaxActiveLoans(),
            dailyRate,
            unpaidFinesTotal,
            policy.getFineBlockThreshold(),
            borrowingBlocked,
            blockReason,
            activeLoans,
            returnHistory,
            new ArrayList<>(fineMap.values()),
            activeHolds,
            pastHolds
        );
    }

    @Transactional
    public int expireStaleReadyHolds() {
        return expireStaleReadyHoldsInternal();
    }

    private int expireStaleReadyHoldsInternal() {
        LocalDate today = LocalDate.now(clock);
        Instant now = Instant.now(clock);
        // Scalar IDs avoid putting stale Hold entities into the persistence context before waiting.
        // Multiple books are always locked in ascending order; ordinary operations touch one book.
        List<Long> bookIds = holdRepository.findReadyBookIdsNeedingCleanup(HoldStatus.READY_FOR_PICKUP, today);
        int count = 0;
        for (Long bookId : bookIds) {
            Book book = bookRepository.findByIdForUpdate(bookId).orElse(null);
            if (book == null) continue;
            count += expireReadyHoldsForBook(book, today, now);
        }
        return count;
    }

    private int expireReadyHoldsForBook(Book book, LocalDate today, Instant now) {
        int count = 0;
        for (Hold hold : holdRepository.findAllByBookIdAndStatusOrderByPlacedAtAscIdAsc(
                book.getId(), HoldStatus.READY_FOR_PICKUP)) {
            Member member = memberRepository.findByIdForUpdate(hold.getMember().getId()).orElse(null);
            boolean inactive = member == null || !member.isActive();
            if (!inactive && (hold.getExpiresOn() == null || !hold.getExpiresOn().isBefore(today))) continue;
            BookCopy releasedCopy = hold.getCopy();
            if (inactive) hold.markCancelled(now);
            else hold.markExpired();
            holdRepository.save(hold);
            if (!inactive && notificationService != null) notificationService.notifyHoldExpired(hold);
            count++;
            promoteNextWaitingOrReleaseCopy(book, releasedCopy, today, now);
        }
        return count;
    }

    private void lockHoldBook(Long holdId) {
        Long bookId = holdRepository.findBookIdById(holdId)
            .orElseThrow(() -> new ResourceNotFoundException("Hold", holdId));
        Book book = bookRepository.findByIdForUpdate(bookId)
            .orElseThrow(() -> new BookNotFoundException(bookId));
        expireReadyHoldsForBook(book, LocalDate.now(clock), Instant.now(clock));
    }

    private void promoteNextWaitingOrReleaseCopy(Book book, BookCopy releasedCopy, LocalDate today, Instant now) {
        Optional<Hold> nextWaiting = nextActiveWaiting(book);
        if (nextWaiting.isPresent()) {
            Hold promoted = nextWaiting.get();
            promoted.markReadyForPickup(now, today.plusDays(Hold.PICKUP_WINDOW_DAYS));
            if (releasedCopy != null) {
                promoted.setCopy(releasedCopy);
                if (bookCopyRepository != null) {
                    releasedCopy.setStatus(BookCopyStatus.ON_HOLD);
                    bookCopyRepository.save(releasedCopy);
                }
            }
            holdRepository.save(promoted);
            if (bookCopyRepository == null) {
                book.markBorrowed();
                bookRepository.save(book);
            }
            if (notificationService != null) {
                notificationService.notifyHoldReady(promoted);
            }
        } else {
            if (releasedCopy != null && bookCopyRepository != null) {
                releasedCopy.setStatus(BookCopyStatus.AVAILABLE);
                bookCopyRepository.save(releasedCopy);
                long avail = bookCopyRepository.countByBookIdAndStatus(book.getId(), BookCopyStatus.AVAILABLE);
                book.setAvailable(avail > 0);
                bookRepository.save(book);
            } else if (!loanRepository.existsByBookIdAndReturnedOnIsNull(book.getId())) {
                book.markReturned();
                bookRepository.save(book);
            }
        }
    }

    public void allocateAvailableCopy(Book book, BookCopy copy) {
        promoteNextWaitingOrReleaseCopy(book, copy, LocalDate.now(clock), Instant.now(clock));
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

    private Map<Long, Integer> computeQueuePositions(List<Hold> activeHolds) {
        List<Long> waitingBookIds = activeHolds.stream()
            .filter(h -> h.getStatus() == HoldStatus.WAITING && h.getBook() != null && h.getBook().getId() != null)
            .map(h -> h.getBook().getId())
            .distinct()
            .toList();
        if (waitingBookIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, Integer> positions = new HashMap<>();
        Map<Long, Integer> counters = new HashMap<>();
        for (Object[] row : holdRepository.findHoldIdsByBookIdsAndStatusOrdered(waitingBookIds, HoldStatus.WAITING)) {
            if (row != null && row.length >= 2 && row[0] instanceof Long bookId && row[1] instanceof Long holdId) {
                positions.put(holdId, counters.merge(bookId, 1, Integer::sum));
            }
        }
        return positions;
    }

    private int computeQueuePosition(Long bookId, Long holdId) {
        List<Hold> waiting = holdRepository.findAllByBookIdAndStatusOrderByPlacedAtAscIdAsc(
            bookId,
            HoldStatus.WAITING
        );
        for (int i = 0; i < waiting.size(); i++) {
            if (waiting.get(i).getId().equals(holdId)) {
                return i + 1;
            }
        }
        return waiting.size();
    }
}
