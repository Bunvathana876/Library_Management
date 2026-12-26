package com.library.management;

import com.library.management.dto.BookCopyRequest;
import com.library.management.exception.BusinessRuleException;
import com.library.management.model.*;
import com.library.management.repository.*;
import com.library.management.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class CirculationEdgeIntegrationTest extends PostgresIntegrationTest {
    @Autowired BookRepository books;
    @Autowired BookCopyRepository copies;
    @Autowired HoldRepository holds;
    @Autowired MemberRepository members;
    @Autowired AppUserRepository users;
    @Autowired BookService bookService;
    @Autowired MemberService memberService;
    @Autowired AccountService accountService;
    @Autowired HoldService holdService;
    @Autowired JdbcTemplate db;

    private Book book() {
        Book book = new Book("Queue " + UUID.randomUUID(), "Library", 2026);
        book.markBorrowed();
        return books.save(book);
    }

    private Member member(String name) {
        return members.save(new Member(name, UUID.randomUUID() + "@member.test"));
    }

    @Test
    void newlyAvailableCopyGoesToOldestActiveHold() {
        Book book = book();
        Member inactive = member("Inactive");
        inactive.setActive(false);
        members.save(inactive);
        Member active = member("Active");
        Hold skipped = holds.save(new Hold(book, inactive, Instant.now().minusSeconds(60)));
        Hold promoted = holds.save(new Hold(book, active, Instant.now()));

        var added = bookService.addCopy(book.getId(), new BookCopyRequest(null, null, null, null));

        assertEquals(BookCopyStatus.ON_HOLD, added.status());
        assertEquals(HoldStatus.CANCELLED, holds.findById(skipped.getId()).orElseThrow().getStatus());
        Hold ready = holds.findById(promoted.getId()).orElseThrow();
        assertEquals(HoldStatus.READY_FOR_PICKUP, ready.getStatus());
        assertEquals(added.id(), ready.getCopy().getId());
    }

    @Test
    void cannotRemoveLastCirculatingCopyWhileReaderWaits() {
        Book book = book();
        BookCopy copy = copies.save(new BookCopy(book, "EDGE-" + book.getId(),
                BookCopyStatus.AVAILABLE, null, null));
        holds.save(new Hold(book, member("Waiting"), Instant.now()));
        assertThrows(BusinessRuleException.class, () -> bookService.updateCopy(book.getId(), copy.getId(),
                new BookCopyRequest(null, null, null, BookCopyStatus.DAMAGED)));
    }

    @Test
    void inactiveReadyHoldReleasesCopyToNextReader() {
        Book book = book();
        Member first = member("First");
        Member next = member("Next");
        Hold ready = holds.save(new Hold(book, first, Instant.now().minusSeconds(60)));
        Hold waiting = holds.save(new Hold(book, next, Instant.now()));
        var copy = bookService.addCopy(book.getId(), new BookCopyRequest(null, null, null, null));
        assertEquals(HoldStatus.READY_FOR_PICKUP, holds.findById(ready.getId()).orElseThrow().getStatus());

        memberService.updateMemberStatus(first.getId(), false);
        assertEquals(1, holdService.expireStaleReadyHolds());

        assertEquals(HoldStatus.CANCELLED, holds.findById(ready.getId()).orElseThrow().getStatus());
        Hold promoted = holds.findById(waiting.getId()).orElseThrow();
        assertEquals(HoldStatus.READY_FOR_PICKUP, promoted.getStatus());
        assertEquals(copy.id(), promoted.getCopy().getId());
    }

    @Test
    void accountAndMemberStatusStayLinkedAndNotificationHistoryBlocksDeletion() {
        Member linked = member("Linked");
        AppUser user = users.save(new AppUser(linked.getEmail(), "hash", UserRole.MEMBER));
        linked.linkAccount(user);
        members.save(linked);
        accountService.updateStatus(user.getId(), false, null);
        assertFalse(members.findById(linked.getId()).orElseThrow().isActive());
        accountService.updateStatus(user.getId(), true, null);
        assertTrue(members.findById(linked.getId()).orElseThrow().isActive());
        memberService.updateMemberStatus(linked.getId(), false);
        assertFalse(users.findById(user.getId()).orElseThrow().isEnabled());

        Member offline = member("Offline");
        db.update("INSERT INTO notifications(recipient_email,recipient_member_id,type,title,message)"
                + " VALUES(?,?,'ACCOUNT','History','Keep')", offline.getEmail(), offline.getId());
        assertThrows(BusinessRuleException.class, () -> memberService.deleteMember(offline.getId()));
    }
}
