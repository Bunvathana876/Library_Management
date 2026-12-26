package com.library.management.repository;

import com.library.management.model.FineStatus;
import com.library.management.model.Loan;
import jakarta.persistence.LockModeType;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface LoanRepository extends JpaRepository<Loan, Long> {
    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByReturnedOnIsNullOrderByDueOnAsc();

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan>
    findAllByReturnedOnIsNullAndDueOnBeforeOrderByDueOnAsc(
        LocalDate today
    );

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByReturnedOnIsNullAndDueOnBetweenOrderByDueOnAsc(
        LocalDate startInclusive,
        LocalDate endInclusive
    );

    boolean existsByBookIdAndReturnedOnIsNull(Long bookId);

    boolean existsByBookIdAndMemberIdAndReturnedOnIsNull(Long bookId, Long memberId);

    long countByMemberIdAndReturnedOnIsNull(Long memberId);

    boolean existsByMemberId(Long memberId);

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByMemberIdAndReturnedOnIsNullOrderByDueOnAsc(Long memberId);

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByMemberIdInAndReturnedOnIsNull(Collection<Long> memberIds);

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByMemberIdAndReturnedOnIsNotNullOrderByReturnedOnDescIdDesc(Long memberId);

    List<Loan> findAllByMemberIdAndFineStatus(Long memberId, FineStatus fineStatus);

    @Query("""
        SELECT l.member.id, COALESCE(SUM(l.fineAmount), 0)
        FROM Loan l
        WHERE l.member.id IN :memberIds AND l.fineStatus = :fineStatus
        GROUP BY l.member.id
        """)
    List<Object[]> sumFineAmountByMemberIdsAndFineStatus(
        @Param("memberIds") Collection<Long> memberIds,
        @Param("fineStatus") FineStatus fineStatus
    );

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByMemberIdAndFineStatusNotOrderByIdDesc(Long memberId, FineStatus fineStatus);

    @EntityGraph(attributePaths = {"book", "copy", "member"})
    List<Loan> findAllByFineStatusNotOrderByIdDesc(FineStatus fineStatus);

    void deleteAllByMemberId(Long memberId);

    @Query("SELECT l.book.id FROM Loan l WHERE l.id = :id")
    Optional<Long> findBookIdById(@Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT l FROM Loan l WHERE l.id = :id")
    Optional<Loan> findByIdForUpdate(@Param("id") Long id);
}
