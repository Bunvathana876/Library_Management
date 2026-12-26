package com.library.management.service;

import com.library.management.config.CirculationPolicyProperties;
import com.library.management.dto.CreateMemberRequest;
import com.library.management.dto.MemberDetailResponse;
import com.library.management.dto.UpdateMemberRequest;
import com.library.management.exception.BusinessRuleException;
import com.library.management.exception.ResourceNotFoundException;
import com.library.management.model.AppUser;
import com.library.management.model.Book;
import com.library.management.model.FineStatus;
import com.library.management.model.Hold;
import com.library.management.model.HoldStatus;
import com.library.management.model.Loan;
import com.library.management.model.Member;
import com.library.management.model.UserRole;
import com.library.management.repository.AppUserRepository;
import com.library.management.repository.HoldRepository;
import com.library.management.repository.LoanRepository;
import com.library.management.repository.MemberRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class MemberServiceTest {

    @Mock
    private MemberRepository memberRepository;

    @InjectMocks
    private MemberService memberService;

    @Test
    void shouldTrimNameAndNormalizeEmailWhenRegistering() {
        CreateMemberRequest request = new CreateMemberRequest(
            "  Sam Reader  ",
            "  SAM@EXAMPLE.COM  "
        );
        when(memberRepository.existsByEmail("sam@example.com"))
            .thenReturn(false);
        when(memberRepository.save(any(Member.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));

        Member registered = memberService.register(request);

        assertEquals("Sam Reader", registered.getFullName());
        assertEquals("sam@example.com", registered.getEmail());
        verify(memberRepository).existsByEmail("sam@example.com");
    }

    @Test
    void shouldRejectAlreadyRegisteredEmail() {
        CreateMemberRequest request = new CreateMemberRequest(
            "Sam Reader",
            "SAM@example.com"
        );
        when(memberRepository.existsByEmail("sam@example.com"))
            .thenReturn(true);

        BusinessRuleException exception = assertThrows(
            BusinessRuleException.class,
            () -> memberService.register(request)
        );

        assertEquals("This email is already registered", exception.getMessage());
    }

    @Test
    void shouldUpdateMemberAndEnforceAccountAndEmailConflicts() {
        LoanRepository loanRepository = mock(LoanRepository.class);
        HoldRepository holdRepository = mock(HoldRepository.class);
        LoanService loanService = mock(LoanService.class);
        AppUserRepository appUserRepository = mock(AppUserRepository.class);
        MemberService fullService = new MemberService(
            memberRepository,
            loanRepository,
            holdRepository,
            loanService,
            CirculationPolicyProperties.defaults(),
            appUserRepository
        );

        AppUser memberAccount = new AppUser("old@example.com", "hash", UserRole.MEMBER);
        ReflectionTestUtils.setField(memberAccount, "id", 10L);
        String originalVersion = memberAccount.getTokenVersion();

        Member member = new Member("Old Name", "old@example.com");
        ReflectionTestUtils.setField(member, "id", 1L);
        member.linkAccount(memberAccount);

        when(memberRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(member));
        when(memberRepository.findByEmailIgnoreCase("new@example.com")).thenReturn(Optional.empty());
        when(appUserRepository.findByEmail("new@example.com")).thenReturn(Optional.empty());
        when(memberRepository.save(member)).thenReturn(member);
        when(loanRepository.findAllByMemberIdInAndReturnedOnIsNull(List.of(1L))).thenReturn(List.of());
        when(loanService.calculateUnpaidFinesByMemberIds(eq(List.of(1L)), any(LocalDate.class), anyList()))
            .thenReturn(Map.of(1L, BigDecimal.ZERO));

        Member updated = fullService.updateMember(
            1L, new UpdateMemberRequest("  New Name  ", "  NEW@EXAMPLE.COM ", " +855-12 ", "  ")
        );
        assertEquals("New Name", updated.getFullName());
        assertEquals("new@example.com", updated.getEmail());
        assertEquals("+855-12", updated.getPhone());
        assertNull(updated.getNotes());
        assertEquals("new@example.com", memberAccount.getEmail());
        assertNotEquals(originalVersion, memberAccount.getTokenVersion());

        // Reject email belonging to another member
        Member otherMember = new Member("Other", "taken-member@example.com");
        ReflectionTestUtils.setField(otherMember, "id", 2L);
        when(memberRepository.findByEmailIgnoreCase("taken-member@example.com")).thenReturn(Optional.of(otherMember));
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.updateMember(1L, new UpdateMemberRequest("Name", "taken-member@example.com", null, null))
        );

        // Reject email belonging to another AppUser
        AppUser otherAccount = new AppUser("taken-user@example.com", "hash", UserRole.MEMBER);
        ReflectionTestUtils.setField(otherAccount, "id", 99L);
        when(memberRepository.findByEmailIgnoreCase("taken-user@example.com")).thenReturn(Optional.empty());
        when(appUserRepository.findByEmail("taken-user@example.com")).thenReturn(Optional.of(otherAccount));
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.updateMember(1L, new UpdateMemberRequest("Name", "taken-user@example.com", null, null))
        );

        // Reject changing email of a linked staff account
        AppUser staffAccount = new AppUser("staff@example.com", "hash", UserRole.LIBRARIAN);
        ReflectionTestUtils.setField(staffAccount, "id", 20L);
        Member staffMember = new Member("Staff", "staff@example.com");
        ReflectionTestUtils.setField(staffMember, "id", 3L);
        staffMember.linkAccount(staffAccount);
        when(memberRepository.findByIdForUpdate(3L)).thenReturn(Optional.of(staffMember));
        when(memberRepository.findByEmailIgnoreCase("staff-new@example.com")).thenReturn(Optional.empty());
        assertThrows(
            BusinessRuleException.class,
            () -> fullService.updateMember(3L, new UpdateMemberRequest("Staff", "staff-new@example.com", null, null))
        );
    }

    @Test
    void shouldUpdateMemberStatusAndRejectDeactivatingWithActiveLoans() {
        LoanRepository loanRepository = mock(LoanRepository.class);
        LoanService loanService = mock(LoanService.class);
        MemberService fullService = new MemberService(
            memberRepository,
            loanRepository,
            null,
            loanService,
            CirculationPolicyProperties.defaults(),
            null
        );

        Member member = new Member("Alice", "alice@example.com");
        ReflectionTestUtils.setField(member, "id", 4L);
        when(memberRepository.findByIdForUpdate(4L)).thenReturn(Optional.of(member));
        when(memberRepository.save(member)).thenReturn(member);
        when(loanRepository.findAllByMemberIdInAndReturnedOnIsNull(List.of(4L))).thenReturn(List.of());
        when(loanService.calculateUnpaidFinesByMemberIds(eq(List.of(4L)), any(LocalDate.class), anyList()))
            .thenReturn(Map.of(4L, BigDecimal.ZERO));

        // Cannot deactivate with active loans
        when(loanRepository.countByMemberIdAndReturnedOnIsNull(4L)).thenReturn(1L);
        assertThrows(BusinessRuleException.class, () -> fullService.updateMemberStatus(4L, false));
        assertTrue(member.isActive());

        // Can deactivate when no active loans, then reactivate
        when(loanRepository.countByMemberIdAndReturnedOnIsNull(4L)).thenReturn(0L);
        Member deactivated = fullService.updateMemberStatus(4L, false);
        assertFalse(deactivated.isActive());
        assertTrue(deactivated.isBorrowingBlocked());
        assertEquals("Deactivated", deactivated.getBorrowingBlockReason());

        Member reactivated = fullService.updateMemberStatus(4L, true);
        assertTrue(reactivated.isActive());
        assertFalse(reactivated.isBorrowingBlocked());
    }

    @Test
    void shouldDeleteOnlyUnlinkedMembersWithoutLoansOrActiveHolds() {
        LoanRepository loanRepository = mock(LoanRepository.class);
        HoldRepository holdRepository = mock(HoldRepository.class);
        MemberService fullService = new MemberService(
            memberRepository,
            loanRepository,
            holdRepository,
            null,
            CirculationPolicyProperties.defaults(),
            null
        );

        Member offline = new Member("Offline", "offline@example.com");
        ReflectionTestUtils.setField(offline, "id", 5L);
        when(memberRepository.findByIdForUpdate(5L)).thenReturn(Optional.of(offline));

        when(loanRepository.existsByMemberId(5L)).thenReturn(true);
        assertThrows(BusinessRuleException.class, () -> fullService.deleteMember(5L));

        when(loanRepository.existsByMemberId(5L)).thenReturn(false);
        when(holdRepository.existsByMemberIdAndStatusIn(eq(5L), anyCollection())).thenReturn(true);
        assertThrows(BusinessRuleException.class, () -> fullService.deleteMember(5L));

        when(holdRepository.existsByMemberIdAndStatusIn(eq(5L), anyCollection())).thenReturn(false);
        fullService.deleteMember(5L);
        verify(holdRepository).deleteAllByMemberId(5L);
        verify(memberRepository).delete(offline);

        Member linked = new Member("Linked", "linked@example.com");
        ReflectionTestUtils.setField(linked, "id", 6L);
        linked.linkAccount(new AppUser("linked@example.com", "hash", UserRole.MEMBER));
        when(memberRepository.findByIdForUpdate(6L)).thenReturn(Optional.of(linked));
        assertThrows(BusinessRuleException.class, () -> fullService.deleteMember(6L));

        when(memberRepository.findByIdForUpdate(999L)).thenReturn(Optional.empty());
        assertThrows(ResourceNotFoundException.class, () -> fullService.deleteMember(999L));
    }

    @Test
    void shouldAssembleMemberDetailWithLoansFinesHoldsAndBlockingFlags() {
        LoanRepository loanRepository = mock(LoanRepository.class);
        HoldRepository holdRepository = mock(HoldRepository.class);
        LoanService loanService = mock(LoanService.class);
        MemberService fullService = new MemberService(
            memberRepository,
            loanRepository,
            holdRepository,
            loanService,
            CirculationPolicyProperties.defaults(),
            null
        );

        Member member = new Member("Bob Reader", "bob@example.com", "012-345", "Regular");
        ReflectionTestUtils.setField(member, "id", 7L);

        Book book1 = new Book("DDIA", "Martin Kleppmann", 2017);
        ReflectionTestUtils.setField(book1, "id", 101L);
        Book book2 = new Book("Clean Code", "Robert C. Martin", 2008);
        ReflectionTestUtils.setField(book2, "id", 102L);

        Loan activeOverdue = new Loan(book1, member, LocalDate.now().minusDays(20), LocalDate.now().minusDays(4));
        ReflectionTestUtils.setField(activeOverdue, "id", 201L);
        Loan returnedPaid = new Loan(book2, member, LocalDate.now().minusDays(40), LocalDate.now().minusDays(26));
        returnedPaid.markReturned(LocalDate.now().minusDays(20));
        returnedPaid.assessFine(new BigDecimal("10.50"));
        returnedPaid.markFinePaid(Instant.now(), "Cash");
        ReflectionTestUtils.setField(returnedPaid, "id", 202L);

        Hold waitingHold = new Hold(book2, member, Instant.now());
        ReflectionTestUtils.setField(waitingHold, "id", 301L);
        Hold pastHold = new Hold(book1, member, Instant.now().minusSeconds(1000));
        pastHold.markCancelled(Instant.now());
        ReflectionTestUtils.setField(pastHold, "id", 302L);

        when(memberRepository.findById(7L)).thenReturn(Optional.of(member));
        when(loanService.calculateUnpaidFinesByMemberIds(eq(List.of(7L)), any(LocalDate.class), anyList()))
            .thenReturn(Map.of(7L, new BigDecimal("12.00")));
        when(loanRepository.findAllByMemberIdAndReturnedOnIsNullOrderByDueOnAsc(7L)).thenReturn(List.of(activeOverdue));
        when(loanRepository.findAllByMemberIdAndReturnedOnIsNotNullOrderByReturnedOnDescIdDesc(7L))
            .thenReturn(List.of(returnedPaid));
        when(loanRepository.findAllByMemberIdAndFineStatusNotOrderByIdDesc(7L, FineStatus.NONE))
            .thenReturn(List.of(returnedPaid));
        when(holdRepository.findAllByMemberIdAndStatusInOrderByPlacedAtDescIdDesc(eq(7L), anyCollection()))
            .thenAnswer(inv -> {
                @SuppressWarnings("unchecked")
                Collection<HoldStatus> statuses = inv.getArgument(1);
                return statuses.contains(HoldStatus.WAITING) ? List.of(waitingHold) : List.of(pastHold);
            });
        when(holdRepository.findBookIdsByBookIdInAndStatusIn(anyCollection(), anyCollection())).thenReturn(Set.of(102L));
        when(holdRepository.findHoldIdsByBookIdsAndStatusOrdered(List.of(102L), HoldStatus.WAITING))
            .thenReturn(List.<Object[]>of(new Object[]{102L, 301L}));

        MemberDetailResponse detail = fullService.getMemberDetail(7L);

        assertEquals(7L, detail.id());
        assertEquals(1, detail.activeLoanCount());
        assertEquals(1, detail.overdueLoanCount());
        assertEquals(new BigDecimal("12.00"), detail.unpaidFinesTotal());
        assertTrue(detail.borrowingBlocked());
        assertTrue(detail.borrowingBlockReason().contains("Unpaid fines"));
        assertEquals(1, detail.activeLoans().size());
        assertEquals(1, detail.returnHistory().size());
        assertEquals(2, detail.fineLoans().size());
        assertEquals(1, detail.activeHolds().size());
        assertEquals(1, detail.activeHolds().getFirst().queuePosition());
        assertEquals(1, detail.pastHolds().size());
    }
}
