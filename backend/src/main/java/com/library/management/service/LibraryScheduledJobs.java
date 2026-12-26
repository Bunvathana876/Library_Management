package com.library.management.service;

import com.library.management.config.CirculationPolicyProperties;
import com.library.management.dto.ScheduledJobRunResponse;
import com.library.management.model.Loan;
import com.library.management.repository.LoanRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;

@Component
public class LibraryScheduledJobs {

    private static final Logger log = LoggerFactory.getLogger(LibraryScheduledJobs.class);

    private final HoldService holdService;
    private final LoanRepository loanRepository;
    private final LoanService loanService;
    private final CirculationPolicyProperties policy;
    private final NotificationService notificationService;
    private final Clock clock;
    private final JdbcTemplate jdbc;

    public LibraryScheduledJobs(HoldService holdService, LoanRepository loanRepository,
            LoanService loanService, CirculationPolicyProperties policy,
            NotificationService notificationService) {
        this(holdService, loanRepository, loanService, policy, notificationService,
                Clock.systemDefaultZone(), null);
    }

    public LibraryScheduledJobs(
            HoldService holdService,
            LoanRepository loanRepository,
            LoanService loanService,
            CirculationPolicyProperties policy,
            NotificationService notificationService,
            Clock clock
    ) {
        this(holdService, loanRepository, loanService, policy, notificationService, clock, null);
    }

    @Autowired
    public LibraryScheduledJobs(
            HoldService holdService,
            LoanRepository loanRepository,
            LoanService loanService,
            CirculationPolicyProperties policy,
            NotificationService notificationService,
            Clock clock,
            JdbcTemplate jdbc
    ) {
        this.holdService = holdService;
        this.loanRepository = loanRepository;
        this.loanService = loanService;
        this.policy = policy;
        this.notificationService = notificationService;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
        this.jdbc = jdbc;
    }

    @Scheduled(cron = "${app.scheduling.hold-expiry-cron:0 */15 * * * *}")
    @Transactional
    public int runHoldExpirationJob() {
        if (!tryJobLock("library:hold-expiration")) {
            log.debug("Hold expiration job skipped because another instance holds the advisory lock");
            return 0;
        }
        int expired = holdService.expireStaleReadyHolds();
        if (expired > 0) {
            log.info("Hold expiration job expired {} ready holds", expired);
        }
        return expired;
    }

    @Scheduled(cron = "${app.scheduling.due-reminders-cron:0 0 8 * * *}")
    @Transactional
    public ScheduledJobRunResponse runDueAndOverdueReminderJob() {
        if (!tryJobLock("library:due-reminders")) {
            log.debug("Due/overdue reminder job skipped because another instance holds the advisory lock");
            return new ScheduledJobRunResponse(0, 0, 0);
        }
        return executeDueAndOverdueReminders();
    }

    @Transactional
    public ScheduledJobRunResponse runAllMaintenanceJobs() {
        int expired = tryJobLock("library:hold-expiration") ? holdService.expireStaleReadyHolds() : 0;
        ScheduledJobRunResponse reminders = tryJobLock("library:due-reminders")
            ? executeDueAndOverdueReminders()
            : new ScheduledJobRunResponse(0, 0, 0);
        return new ScheduledJobRunResponse(
            expired,
            reminders.dueSoonNotifications(),
            reminders.overdueNotifications()
        );
    }

    private ScheduledJobRunResponse executeDueAndOverdueReminders() {
        LocalDate today = LocalDate.now(clock);
        LocalDate horizon = today.plusDays(policy.getDueSoonDays());

        int dueSoonSent = 0;
        List<Loan> dueSoonLoans = loanRepository.findAllByReturnedOnIsNullAndDueOnBetweenOrderByDueOnAsc(today, horizon);
        for (Loan loan : dueSoonLoans) {
            if (notificationService.notifyDueSoon(loan)) {
                dueSoonSent++;
            }
        }

        int overdueSent = 0;
        List<Loan> overdueLoans = loanRepository.findAllByReturnedOnIsNullAndDueOnBeforeOrderByDueOnAsc(today);
        for (Loan loan : overdueLoans) {
            BigDecimal accrued = loanService.calculateAccruedFine(loan, today);
            if (notificationService.notifyOverdue(loan, accrued, today)) {
                overdueSent++;
            }
        }

        if (dueSoonSent > 0 || overdueSent > 0) {
            log.info("Reminder job created {} due-soon and {} overdue notifications", dueSoonSent, overdueSent);
        }

        return new ScheduledJobRunResponse(0, dueSoonSent, overdueSent);
    }

    private boolean tryJobLock(String jobKey) {
        if (jdbc == null) {
            return true;
        }
        return Boolean.TRUE.equals(jdbc.queryForObject(
            "SELECT pg_try_advisory_xact_lock(hashtextextended(?, 2))",
            Boolean.class,
            jobKey
        ));
    }
}
