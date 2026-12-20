# Athenaeum System Readiness Audit & Step-by-Step Update Plan

- **Audit Date:** 2026-12-19
- **Audited Git Revision:** Branch `feature/update-readme` at `c675a20` (`main` is at `cb81a84`, 1 commit behind)
- **Overall Verdict:** **CONDITIONAL NO-GO for unrestricted public production / GO for a small internal pilot after Phase 0 fixes.**

## Executive Verdict

Athenaeum has a genuinely strong engineering foundation—well beyond a standard CRUD app. Transactional circulation locking, verified email registration with staff approval for offline membership claims, instant JWT revocation via `token_version`, PostgreSQL-backed login rate limiting, a clean responsive UI across both the member/staff workspace and the public site, zero production npm vulnerabilities, and **308/308 passing automated tests** are all already working.

However, the system is **not ready for unrestricted public launch today** because of **6 launch-blocking gaps** in Phase 0:
1. Silent session breakage immediately after a signed-in user changes their password.
2. Production Nginx edge hardening gaps (no port `80` → HTTPS redirect, no HSTS, no CSP, missing `Permissions-Policy`, no `gzip`, duplicate security headers on the public site proxy).
3. Explicit `:443` port formatting inside production verification email links (`RegistrationMail`).
4. Internal tech-stack and port leaks (`"Spring Boot ... port 8080"`) in user-facing error messages.
5. No self-service **"Forgot password"** flow for members or staff.
6. Pending operational & pre-launch gates (unmerged branch `feature/update-readme`, historical V8 link reconciliation if upgrading an existing DB, DNS/TLS/SMTP setup, and first admin bootstrap).

Beyond Phase 0, code inspection surfaced key **scalability bottlenecks** (N+1 queries, write locks/writes running on `GET` endpoints, unbounded list responses, and missing partial indexes), several **circulation & lock/deletion edge cases** (deactivated members in hold queues, repaired/added copies bypassing holds, unlocked member lookups during hold placement, and `ON DELETE RESTRICT` constraint clashes on member deletion), and **9 high-value product & feature ideas** in Phase 5.

Work through the **32-step checklist** below in order. Each step explains **why it matters**, **where it lives**, and **how to update it**.

---

## 1. Live Verification Snapshot (Updated 2026-12-20)

| Check | Command | Actual Result |
| --- | --- | --- |
| Backend full suite + PostgreSQL 17.12 Testcontainers + Flyway | `cd backend && ./mvnw -B verify` | **PASS** — 167 tests, 0 failures, 0 errors, 0 skipped (full Testcontainers suite verified via GitHub Actions CI `./mvnw -B verify`; 96 non-Docker unit/slice tests verified locally) |
| Management frontend typecheck, tests & build | `cd frontend && npm run typecheck && npm test && npm run build` | **PASS** — 32 test files / 107 tests passed; main JS `472.94 kB` (`132.29 kB` gzip), scanner chunk `459.11 kB` (`120.13 kB` gzip), CSS `66.22 kB` (`12.15 kB` gzip). Note: no `lint` script configured. |
| Public website lint, typecheck, tests & prod build | `cd public-website && npm run lint && npm run typecheck && npm test && VITE_MEMBER_APP_URL=https://members.example.test/ npm run build` | **PASS** — ESLint clean, 6 test files / 34 tests passed; main JS `278.22 kB` (`88.93 kB` gzip), CSS `13.19 kB` (`3.80 kB` gzip) |
| Docker Compose configs | `docker compose -f compose.yaml config --quiet`, `compose.staging.yaml`, `compose.production.yaml` | **PASS** — All 3 valid (`COMPOSE_OK`) |
| Frontend npm security audit | `npm audit --omit=dev` in `frontend/` and `public-website/` | **PASS** — 0 vulnerabilities in both apps |
| Repo hygiene check | `git status -s` & `git log -n 10 --oneline` | `feature/update-readme` contains the hardened test suite pushed cleanly; `.env` is untracked/ignored |

---

## 2. What Is Already Production-Grade (Keep & Protect)

Do not weaken or remove these existing safeguards while implementing updates:

- **Concurrency-safe circulation locking:** Global lock hierarchy (`Book -> Member -> Loan/Hold -> Copy`) backed by `PESSIMISTIC_WRITE` row locks and proven by PostgreSQL concurrency tests (`CirculationConcurrencyIntegrationTest`).
- **Verified registration & safe membership claims:** 32-byte `SecureRandom` SHA-256 hashed tokens passed in URL fragments (`#verify=...`), mandatory staff approval to link existing offline member profiles, and rate-limited requests (`RegistrationService.java`, Flyway `V10`).
- **Immediate JWT revocation & optimistic locking:** Changing a password, disabling an account, or changing a role rotates `token_version`, enforced on every request in `JwtConfig.java`, with JPA `@Version` (`row_version`) preventing silent concurrent overwrites (Flyway `V7`).
- **Distributed login rate limiting:** PostgreSQL HMAC-bucketed counters (`LoginLimits.java`, Flyway `V13`) reserve slots *before* BCrypt hashing so concurrent brute-force requests cannot bypass limits.
- **Separated public vs member apps:** Read-only public catalog (`public-website/`, `index,follow` in production builds, self-hosted fonts) and authenticated member/staff workspace (`frontend/`, `noindex, nofollow`) run on separate origins.
- **Existing QR & barcode circulation tooling:** Camera/keyboard barcode scanner (`CirculationScannerModal.tsx`), Member QR Pass (`MyBookshelfPage.tsx` lines 198–230 and `MembersPage.tsx` via `QrCodeCanvas.tsx`), and catalog QR (`BookDetailModal.tsx`), alongside `useConfirmation` dialogs and verified responsive layouts.

---

## 3. Complete Step-by-Step Update Plan (Phases 0–5, 32 Steps)

### Phase 0 — Launch Blockers (Must Fix Before Public Go-Live)

- [x] **Step 1 — Fix Silent Session Breakage After Password Change**
  - **Why it matters:** When a signed-in user changes their own password, `AccountService.changeOwnPassword` saves the new hash and rotates `token_version` (via `AppUser`), immediately revoking their active JWT on the backend. However, `ChangePasswordModal` simply closes and shows a success toast without updating or clearing the stored session—leaving the user looking signed in until their next click or 30-second notification poll fails with `401`.
  - **Exact location:** `frontend/src/components/forms/ChangePasswordModal.tsx` (lines 74–80) and `backend/src/main/java/com/library/management/service/AccountService.java` (lines 70–84).
  - **How to update:**
    1. Pick one clean contract:
       - *Simpler:* Call `logout()` from `useAuth()` inside `ChangePasswordModal` on success, close the modal, show `"Password updated. Sign in with your new password."`, and open the sign-in dialog.
       - *Smoother UX:* Have `POST /api/auth/change-password` rotate `token_version` (invalidating all other sessions) and return a fresh `LoginResponse` token for the current session, then update `AuthContext` state/storage.
    2. Add a frontend regression test verifying the session never remains in a broken half-signed-in state.

- [x] **Step 2 — Harden Production Nginx Edge Proxy**
  - **Why it matters:** `deploy/production.nginx.conf.template` is missing key HTTP redirect, transport security, compression, and header-deduplication directives:
    1. No HTTP port `80` server block redirecting visitors to HTTPS (plain `http://` visits time out).
    2. Missing `Strict-Transport-Security` (HSTS), strict `Content-Security-Policy` (critical while JWT resides in `localStorage`), and `Permissions-Policy "camera=(self), microphone=(), geolocation=()"` (required by the barcode scanner and currently only set in `frontend/nginx.conf` line 16).
    3. No `gzip on;` on the production edge server—serves ~473 kB main JS, ~459 kB scanner JS, and ~66 kB CSS uncompressed.
    4. Missing `http2 on;`, TLS session caching (`ssl_session_cache`), `ssl_session_tickets off;`, `proxy_http_version 1.1`, and explicit proxy timeouts.
    5. Duplicate response headers on `PUBLIC_HOST`: while `public-website/Dockerfile` (line 14) already removes `X-Robots-Tag` during production builds, both `deploy/production.nginx.conf.template` (lines 23–25) and `public-website/nginx.conf` (lines 11–13) still emit `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy`.
  - **Exact location:** `deploy/production.nginx.conf.template`, `public-website/nginx.conf`, `public-website/Dockerfile` (line 14), and `frontend/nginx.conf` (line 16).
  - **How to update:**
    1. Add a port `80` `server` block returning `301 https://$host$request_uri` (allowing `/.well-known/acme-challenge/` if using HTTP-01 TLS renewal).
    2. Enable `http2 on;`, `ssl_session_cache shared:SSL:10m;`, `ssl_session_timeout 1d;`, `ssl_session_tickets off;`, and `gzip on;` across CSS/JS/JSON/SVG.
    3. Add `Strict-Transport-Security "max-age=31536000; includeSubDomains" always;`, a strict `Content-Security-Policy`, and `Permissions-Policy "camera=(self), microphone=(), geolocation=()" always;` on the member server block.
    4. Set `proxy_http_version 1.1;` and explicit `proxy_connect_timeout` / `proxy_read_timeout` on proxied locations.
    5. Hide duplicated upstream headers on the `PUBLIC_HOST` proxy block (`proxy_hide_header X-Content-Type-Options;`, `X-Frame-Options`, `Referrer-Policy`) so each header appears once.

- [x] **Step 3 — Strip Default `:443` Port from Production Verification Email URLs**
  - **Why it matters:** `compose.production.yaml` (line 46) builds `LIBRARY_MEMBER_APP_URL` as `https://${MEMBER_HOST}:${HTTPS_PORT:-443}/`. While JS `new URL()` in `public-website/src/memberAppUrl.ts` normalizes `:443` away, Java's `URI.toASCIIString()` in `RegistrationMail` (line 39) keeps `:443` verbatim—producing ugly email links like `https://members.yourdomain.com:443/#verify=...` that look suspicious to users and spam filters.
  - **Exact location:** `compose.production.yaml` (line 46) and `backend/src/main/java/com/library/management/service/RegistrationMail.java` (line 39).
  - **How to update:**
    1. In `RegistrationMail`, strip default ports (`443` for `https`, `80` for `http`) when constructing `applicationUrl` (e.g., rebuild the `URI` with `port = -1` when it matches the scheme's default port).
    2. Add a unit test in `backend/src/test/java/com/library/management/service/RegistrationMailTest.java` verifying `https://members.example.test:443/` generates links beginning with `https://members.example.test/#verify=`.

- [x] **Step 4 — Remove Internal Tech-Stack & Port Leaks from User-Facing Errors**
  - **Why it matters:** When the backend is unreachable or restarting (`502`/`503`/`504` or `TypeError` network errors), users see developer debugging text exposing internal framework and port details (`"Verify Spring Boot is running on port 8080."` and `"Cannot reach the Spring Boot API server. Make sure the backend is running on port 8080."`).
  - **Exact location:** `frontend/src/utils/errors.ts` (lines 57–60 and 77–79) and `frontend/src/utils/__tests__/errors.test.ts`.
  - **How to update:**
    1. Replace both messages in `frontend/src/utils/errors.ts` with plain, user-friendly guidance (e.g., `"The library service is temporarily unavailable. Please wait a moment and try again."` and `"Unable to reach the library server. Check your internet connection and try again."`).
    2. Update `frontend/src/utils/__tests__/errors.test.ts` to assert the updated copy.

- [ ] **Step 5 — Build Self-Service "Forgot Password" Flow**
  - **Why it matters:** Neither patrons nor staff can reset a forgotten password themselves; an `ADMIN` must intervene manually in Staff & Accounts.
  - **Exact location:** `backend/src/main/java/com/library/management/controller/AuthController.java`, new `PasswordResetService.java`, Flyway `V14`, `frontend/src/components/forms/SignInModal.tsx`, `frontend/src/main.tsx` (`#reset=` handler), and new `ResetPassword.tsx`.
  - **How to update:** Mirror the security model proven in `RegistrationService`:
    1. Add `POST /api/auth/forgot-password` accepting `{ email }` and returning `202 Accepted` unconditionally so attackers cannot enumerate accounts.
    2. Rate-limit requests by IP and HMAC-hashed normalized email (reusing `LoginLimits` pattern).
    3. Generate a 32-byte `SecureRandom` token, persist only its SHA-256 hash with a 15–30 minute expiry in `password_reset_tokens`, and email `<member_url>#reset=<token>`.
    4. Add `POST /api/auth/reset-password` checking `PasswordPolicy.validNewPassword(password)` inside a transaction, deleting the token conditionally (`WHERE token_hash=? AND expires_at>clock_timestamp()`), updating `password_hash`, and rotating `token_version`.
    5. **Security rule:** Never re-enable a disabled account (`enabled = false`) during password reset.

- [ ] **Step 6 — Complete Pre-Launch Git, Data & Environment Gates**
  - **Why it matters:** Operational missteps cause as many outages as code defects.
  - **Exact location:** Git repository, `docs/P0_STEP_01_REGISTRATION_SECURITY_REPORT.md`, and `docs/PRODUCTION.md`.
  - **How to update (in order):**
    1. Merge `feature/update-readme` (`c675a20`) into `main` via PR, confirm CI passes on `main`, and tag the release (e.g., `v1.0.0`).
    2. If upgrading an **existing** database rather than starting from a fresh volume, reconcile historical V8 account-to-member links against independent library records before enabling public registration (`docs/P0_STEP_01_REGISTRATION_SECURITY_REPORT.md`).
    3. Point live DNS records for `MEMBER_HOST` and `PUBLIC_HOST` at the server and provision TLS certificates (`fullchain.pem`, `privkey.pem`) covering both hostnames.
    4. Configure authenticated STARTTLS SMTP (`SPRING_MAIL_*` + `LIBRARY_EMAIL_FROM`) with valid SPF, DKIM, and DMARC DNS records.
    5. Create the private `0600` env file outside Git with generated `LIBRARY_DB_PASSWORD` (>= 32 chars) and `LIBRARY_JWT_SECRET_BASE64`, start `compose.production.yaml`, and provision the initial `ADMIN` using `admin_access first` (`docs/PRODUCTION.md`).

---

### Phase 1 — Core Security, Auth & Circulation Integrity (High Priority)

- [ ] **Step 7 — Upgrade Session Handling & Fix `AuthProvider` Render Side Effect**
  - **Why it matters:**
    - Access tokens expire hard after 30 minutes (`application.properties` line 23) with no refresh mechanism—desk staff get logged out abruptly mid-shift.
    - Storing the JWT in `localStorage` (`AuthContext.tsx` lines 45 & 66) exposes it to any potential XSS vulnerability.
    - `AuthProvider` calls `configureHttpClient(...)` directly in the React render body (`AuthContext.tsx` lines 95–106), an anti-pattern under Concurrent/StrictMode rendering.
  - **Exact location:** `backend/src/main/resources/application.properties` (line 23), `JwtService.java`, `AuthController.java`, and `frontend/src/context/AuthContext.tsx` (lines 45, 66, 95–106, 171–177).
  - **How to update:**
    1. Move `configureHttpClient(...)` out of the render body into `useEffect` (backed by stable refs).
    2. Introduce rotating opaque refresh tokens in `HttpOnly; Secure; SameSite=Lax` cookies (`POST /api/auth/refresh`, `POST /api/auth/logout`), shorten access tokens to 10–15 minutes held in memory, and tie refresh token validity to `AppUser.enabled` and `token_version`.

- [ ] **Step 8 — Complete Staff Workflows for Membership Claims & Book Suggestions**
  - **Why it matters:**
    - Staff can *approve* a membership claim in `MembershipClaims.tsx`, but cannot *reject* mistaken or fraudulent claims—stale claims stay queued for 7 days.
    - Staff can click *"Add to catalog"* on a reader suggestion in `BookSuggestions.tsx`, but cannot *dismiss* duplicates, spam, or out-of-scope requests.
    - `POST /api/me/book-suggestions` (`BookSuggestionController.java`) has no per-member pending cap, and `book_suggestions` (`V12`) has no `created_at` timestamp or demand count (`COUNT(*)`) when multiple readers suggest the same title.
    - `BookSuggestionService.fulfill` (lines 76–88) inserts `SUGGESTED_BOOK_ADDED` notifications via raw SQL instead of `NotificationService`, so readers do not receive email notifications or safe Unicode truncation when their requested book is added.
    - Neither queue surfaces a live pending count badge in the UI.
  - **Exact location:** `RegistrationController.java`, `RegistrationService.java`, `MembershipClaims.tsx`, `BookSuggestionController.java`, `BookSuggestionService.java`, `BookSuggestions.tsx`, `V12__book_suggestions.sql`.
  - **How to update:**
    1. Add `POST /api/membership-claims/{id}/reject` (staff-only) with a UI reject action and confirmation.
    2. Add `DELETE /api/book-suggestions/{id}` (or `DISMISSED` status) + a **Dismiss** button in `SuggestionInbox`.
    3. Enforce a pending suggestion cap per member (e.g., max 10 active suggestions), record `created_at`, and display reader request counts in the staff queue.
    4. Route `SUGGESTED_BOOK_ADDED` alerts through `NotificationService` so email alerts and Unicode truncation apply consistently.
    5. Display live pending count badges in `MembersPage` and `BooksPage`.

- [ ] **Step 9 — Fix Circulation, Lock & Deletion Edge Cases**
  - **Why it matters:** Six domain edge cases exist across circulation and account/member services:
    1. **Deactivated member hold promotion:** `LoanService.returnBook` (lines 279–299), `LoanService.expireStaleReadyHoldsForBook` (lines 568–581), and `HoldService.promoteNextWaitingOrReleaseCopy` (lines 379–401) promote the first `WAITING` hold even if `member.isActive() == false`—locking a copy `ON_HOLD` for 3 days for a deactivated member.
    2. **Added/repaired copies ignore holds & damaged/lost copies leave orphaned queues:** `BookService.addCopy` (lines 220–253) and `BookService.updateCopy` (lines 256–290) do not check `WAITING` holds when a copy becomes `AVAILABLE` (letting walk-ins borrow ahead of the queue), nor handle active `WAITING` holds if the last circulating copy is marked `DAMAGED`/`LOST`.
    3. **Unlocked `Member` during hold placement & profile updates:** `HoldService.placeHold` (lines 112–130) loads `Member` without `findByIdForUpdate` (after acquiring the `Book` lock), and `MemberService.updateMember` (lines 190–222) uses `findById` instead of `findByIdForUpdate`.
    4. **Broken offline member deletion & raw DB error on book deletion:** In `V9`, `notifications.recipient_member_id` references `members(id) ON DELETE RESTRICT`, yet `MemberService.deleteMember` (lines 240–262) does not check or handle past notifications—so deleting an offline member with past notifications hits an unhandled `DataIntegrityViolationException`. Similarly, `BookService.deleteBook` (lines 202–206) relies on the FK constraint instead of checking `loanRepository` / `holdRepository` up front to return a clear `BusinessRuleException`.
    5. **Member vs AppUser activation asymmetry:** `AccountService.updateStatus` (lines 87–105) leaves `Member.active` unchanged, and `MemberService.updateMemberStatus` (lines 225–237) leaves `AppUser.enabled` unchanged (so deactivated members can still log in and save Want-to-Read or submit suggestions).
    6. **Inconsistent `Clock` injection:** `LoanService` injects `Clock`, whereas `HoldService`, `MemberService`, `LibraryScheduledJobs` (line 55), and `NotificationService` call `LocalDate.now()` / `Instant.now()` directly.
  - **Exact location:** `LoanService.java`, `HoldService.java`, `BookService.java`, `MemberService.java`, `AccountService.java`, `LibraryScheduledJobs.java`, `NotificationService.java`.
  - **How to update:**
    1. When promoting the next `WAITING` hold, skip and auto-cancel holds owned by deactivated members until an active member is found or the queue is empty.
    2. Extract a shared hold-promotion/copy-allocation helper called by `returnBook`, `cancelHold`, `addCopy`, and `updateCopy` so any newly `AVAILABLE` copy fills the oldest active `WAITING` hold.
    3. Acquire `findByIdForUpdate` on `Member` (preserving global `Book -> Member` order) in `HoldService.placeHold` and `MemberService.updateMember`.
    4. Guard `MemberService.deleteMember` and `BookService.deleteBook` with explicit domain checks (and clear messages), deciding whether unlinked notifications block deletion or are safely anonymized.
    5. Synchronize or clearly surface linked `AppUser.enabled` and `Member.active` states in both `MembersPage` and `AdminUsersPage`.
    6. Inject the Spring `Clock` bean consistently across `HoldService`, `MemberService`, `LibraryScheduledJobs`, and `NotificationService`.

- [ ] **Step 10 — Complete Global Exception Handling, `Retry-After` Headers & Privacy Cleanup**
  - **Why it matters:**
    - `GlobalExceptionHandler.java` lacks handlers for JPA `ObjectOptimisticLockingFailureException` (currently `500` on concurrent `AppUser` edits), `MethodArgumentTypeMismatchException` (invalid path ID format -> `500` instead of `400`), and a generic fallback `Exception` handler.
    - Rate-limited `429` responses in `LoginLimits.java` and `RegistrationLimits.java` omit the `Retry-After` header.
    - `RegistrationLimits.java` + `RegistrationController.java` (lines 41–42, 49) store raw IPs and emails in `registration_limits.bucket`, whereas `LoginLimits.java` HMAC-hashes them.
    - `NotificationService.java` (line 203) logs raw recipient email PII on SMTP errors (`"Failed to send notification email to {}: {}"`).
    - `VerifyRegistration.tsx` lacks a show/hide password toggle, strength/UTF-8 byte meter, and confirm-password field (unlike `ChangePasswordModal.tsx`).
  - **Exact location:** `GlobalExceptionHandler.java`, `LoginLimits.java`, `RegistrationLimits.java`, `RegistrationController.java`, `NotificationService.java` (line 203), `VerifyRegistration.tsx`.
  - **How to update:**
    1. Add `@ExceptionHandler(ObjectOptimisticLockingFailureException.class)` -> `409 Conflict`, `MethodArgumentTypeMismatchException` -> `400 Bad Request`, and a catch-all `@ExceptionHandler(Exception.class)` logging server-side and returning generic `500` `ProblemDetail`.
    2. Compute remaining window seconds and emit `Retry-After` headers on HTTP `429` responses.
    3. HMAC-hash `RegistrationLimits` bucket keys with the app `SecretKey`.
    4. Redact email addresses in `NotificationService.java` warning logs (log notification type/domain only).
    5. Add password visibility toggle, byte-length/strength meter (`PasswordPolicy`), and confirm-password validation to `VerifyRegistration.tsx`.

- [ ] **Step 11 — Decouple SMTP Delivery from Transactions & Request Threads (Durable Mail Outbox)**
  - **Why it matters:**
    - `RegistrationService.request()` (line 80) invokes synchronous `mail.send(...)` *inside* `@Transactional` while holding a PostgreSQL advisory lock and a HikariCP connection. With 5s connect/read/write timeouts (`application.properties` lines 68–70), slow SMTP holds DB connections up to 15 seconds per request and risks pool exhaustion.
    - `NotificationService` sends emails synchronously inside `afterCommit()` on user HTTP threads and sequentially on a single scheduler thread (`LibraryScheduledJobs.runDueAndOverdueReminderJob`, line 53); transient SMTP failures drop emails permanently.
  - **Exact location:** `RegistrationService.java` (line 80), `NotificationService.java` (lines 165–205), `LibraryScheduledJobs.java` (line 53).
  - **How to update:**
    1. Add a PostgreSQL `email_outbox` table (`id, recipient_email, subject, body, status, attempts, max_attempts, next_attempt_at, last_error, created_at`), enqueue rows inside transactions, and process batches via `FOR UPDATE SKIP LOCKED` outside DB transactions with exponential backoff.
    2. Move `RegistrationMail.send` outside the `@Transactional` advisory lock in `RegistrationService.request()` (persist token first, send mail outside transaction, and delete/compensate on immediate send failure).

---

### Phase 2 — Database & Scalability (Before Growing Past ~500 Books/Members)

- [ ] **Step 12 — Eliminate N+1 Query Bombs Across Loans, Members, Holds & Books**
  - **Why it matters:** Current list endpoints multiply SQL queries linearly with record counts:
    - `Loan.java` and `Hold.java` define `LAZY` `@ManyToOne` associations (`book`, `copy`, `member`) fetched without `@EntityGraph` or `JOIN FETCH`, firing up to 3 extra queries per row during DTO mapping.
    - `LoanService.getFineLoans()` (lines 446–454) calls `isFineBlocked()` per row without caching; `getActiveLoans()` and `getOverdueLoans()` fire 2 queries per distinct member in `computeBlockedMap` (lines 616–624).
    - `MemberService.enrichMembers()` (lines 290–327) loads **every active loan in the entire database** even when inspecting a single member (`getMemberDetail`), then fires 2 queries (`calculateUnpaidFines`) per member—1,000 members trigger ~2,000+ SQL queries on `GET /api/members`.
    - `HoldService.getBookshelf()` (lines 281, 305–311, 416–427) and `BookService.enrichBookSummaries()` (line 399) scan all active holds globally instead of filtering to the requested `bookIds`.
  - **Exact location:** `LoanRepository.java`, `HoldRepository.java`, `LoanService.java`, `MemberService.java`, `HoldService.java`, `BookService.java`.
  - **How to update:**
    1. Add `@EntityGraph(attributePaths = {"book", "copy", "member"})` on list queries in `LoanRepository` and `HoldRepository`.
    2. Replace per-member fine calculations with batched SQL aggregations (`GROUP BY member_id`).
    3. Scope `MemberService.getMemberDetail(id)` strictly to that member's loans instead of scanning `findAllByReturnedOnIsNullOrderByDueOnAsc()`.
    4. Filter active hold and queue-position queries to the relevant `bookIds` (calculating positions in one SQL `ROW_NUMBER() OVER (PARTITION BY book_id ORDER BY placed_at, id)` query).
    5. Add an integration test asserting bounded SQL statement counts via Hibernate `Statistics`.

- [ ] **Step 13 — Stop Running Write Locks & Transactions on `GET` Endpoints**
  - **Why it matters:**
    - `HoldService.getBookshelf()` (lines 251–258) and `HoldService.getActiveHoldsForDesk()` (lines 222–225) are read-write `@Transactional` methods calling `expireStaleReadyHoldsInternal()` on every `GET /api/me/bookshelf` and `GET /api/holds/active`—taking `FOR UPDATE` row locks across books and inserting notifications during read traffic.
    - `MemberPortalController.getWantToRead()` (line 48 — `GET /api/me/want-to-read`) and `BookSuggestionController.mine()` (line 36 — `GET /api/me/book-suggestions`) call `memberService.ensureMemberForEmail(...)`, which acquires a `PESSIMISTIC_WRITE` (`FOR UPDATE`) lock on `app_users` (line 276 of `MemberService.java`) on every read request.
  - **Exact location:** `HoldService.java` (lines 222–258), `MemberPortalController.java` (line 48), `BookSuggestionController.java` (line 36), `MemberService.java` (lines 273–288).
  - **How to update:**
    1. Mark `getBookshelf` and `getActiveHoldsForDesk` `@Transactional(readOnly = true)`, raise `hold-expiry-cron` frequency (e.g., every 15 minutes instead of once daily at 2 AM), and keep on-demand expiration strictly in write operations (`borrow`, `placeHold`, `fulfillReadyHold`, `cancelHold`).
    2. Use a read-only member lookup (`@Transactional(readOnly = true)`) for `GET` endpoints in `MemberPortalController`, `BookSuggestionController`, and `HoldService.getBookshelf`, falling back to `ensureMemberForEmail` only if no linked profile exists yet.

- [ ] **Step 14 — Implement Server-Side Pagination, Sorting, SQL Filtering & Response DTOs**
  - **Why it matters:**
    - `GET /api/books`, `GET /api/members`, `GET /api/loans/*`, `GET /api/holds/active`, and `GET /api/admin/users` return entire database tables unbounded with no `LIMIT`/`OFFSET`.
    - `BookService.getAllBooks()` (lines 82–87) filters `category` in Java memory after fetching all rows, and `BookRepository.searchBooks` (lines 24–36) runs leading-wildcard `LIKE '%...%'` across 6 columns (causing full table scans).
    - `BookController` and `MemberController` serialize JPA `@Entity` classes (`Book`, `Member`) directly instead of response DTOs.
    - `BookSuggestionService.lockQueue()` (line 23) issues `LOCK TABLE book_suggestions IN SHARE ROW EXCLUSIVE MODE`, blocking concurrent writes unnecessarily.
  - **Exact location:** `BookController.java`, `BookService.java`, `BookRepository.java`, `MemberController.java`, `LoanController.java`, `HoldController.java`, `AdminAccountController.java`, `BookSuggestionService.java`, `frontend/`, `public-website/`.
  - **How to update:**
    1. Introduce `Pageable` / `PageResponse<T>` across list endpoints and update `frontend/` and `public-website/` to request pages with server-side search, filter, and sort.
    2. Push `category` filtering into JPQL/SQL in `BookRepository`.
    3. Add PostgreSQL `pg_trgm` GIN indexes (or generated `tsvector` GIN index) for fast search.
    4. Introduce explicit `BookResponse` and `MemberResponse` DTOs so JPA entities never serialize directly as API contracts.
    5. Replace table-wide `LOCK TABLE book_suggestions` with a scoped PostgreSQL advisory lock (`pg_advisory_xact_lock`).

- [ ] **Step 15 — Add Missing Partial Indexes & Distributed Scheduler Locking (Flyway `V14`)**
  - **Why it matters:** Hot queries lack partial indexes, `NotificationRepository.insertIfAbsent` (line 35) bypasses `members_normalized_email`, and `LibraryScheduledJobs` has no distributed lock if >1 API instance ever runs concurrently.
  - **Exact location:** New Flyway migration, `NotificationRepository.java` (line 35), `LibraryScheduledJobs.java`.
  - **How to update:**
    1. Add partial/targeted indexes:
       - `CREATE INDEX idx_loans_active_due ON loans (due_on) WHERE returned_on IS NULL;`
       - `CREATE INDEX idx_holds_ready_expiry ON holds (expires_on, book_id) WHERE status = 'READY_FOR_PICKUP';`
       - `CREATE INDEX idx_notifications_member_unread ON notifications (recipient_member_id) WHERE read_at IS NULL;`
       - `CREATE INDEX idx_registration_limits_until ON registration_limits (until_at);`
       - `CREATE INDEX idx_registration_tokens_expires ON registration_tokens (expires_at);`
       - `CREATE INDEX idx_membership_claims_expires ON membership_claims (expires_at);`
       - `CREATE INDEX idx_book_suggestions_title_author ON book_suggestions (lower(title), lower(author));`
    2. Update `NotificationRepository.insertIfAbsent` line 35 to `lower(trim(email)) = lower(trim(:email))` so PostgreSQL uses the `members_normalized_email` index.
    3. Guard `LibraryScheduledJobs` methods with ShedLock (`shedlock-spring` + JDBC provider) or `pg_try_advisory_xact_lock(...)`.

---

### Phase 3 — Frontend Architecture, Code Quality & Public SEO

- [ ] **Step 16 — Add ESLint to `frontend/`, Enforce in CI & Clean Dead Code**
  - **Why it matters:** `public-website/` enforces ESLint cleanly, whereas `frontend/package.json` has **no `lint` script at all**. Because `.github/workflows/ci.yml` (line 57) uses `npm run lint --if-present`, CI silently skips linting the management app. Additionally, `frontend/src/api/healthApi.ts` is unused dead code kept alive only by mocks in two test files (`catalogState.test.tsx`, `memberCheckoutFlow.test.tsx`).
  - **Exact location:** `frontend/package.json`, `.github/workflows/ci.yml` (line 57), `frontend/src/api/healthApi.ts`, `frontend/src/__tests__/catalogState.test.tsx`, `frontend/src/__tests__/memberCheckoutFlow.test.tsx`.
  - **How to update:**
    1. Install `eslint`, `typescript-eslint`, `eslint-plugin-react-hooks`, and `eslint-plugin-jsx-a11y` in `frontend/` (matching `public-website/`).
    2. Add `"lint": "eslint src"` to `frontend/package.json` and resolve surfaced hook/a11y warnings.
    3. Remove `--if-present` in `.github/workflows/ci.yml` line 57 so CI enforces linting on both apps.
    4. Remove unused `frontend/src/api/healthApi.ts` and its stale test mocks.

- [ ] **Step 17 — Add Error Boundaries, Route Code-Splitting & Self-Hosted Fonts**
  - **Why it matters:**
    - Neither `frontend` nor `public-website` has a React `ErrorBoundary`—any unexpected render error leaves a blank white screen.
    - `frontend` eagerly bundles all 6 pages (`472.87 kB` main JS) even for anonymous visitors.
    - `frontend/index.html` (lines 19–24) loads `Inter` and `Newsreader` from external `fonts.googleapis.com` / `fonts.gstatic.com`, whereas `public-website` already self-hosts fonts via `@fontsource`.
  - **Exact location:** `frontend/src/App.tsx`, `frontend/index.html` (lines 19–24), `public-website/src/main.tsx`.
  - **How to update:**
    1. Wrap both apps in a clean `ErrorBoundary` with a `"Something went wrong — Reload page"` recovery state.
    2. Convert `AdminUsersPage`, `LoansPage`, `MembersPage`, and `MyBookshelfPage` in `frontend/src/App.tsx` to `React.lazy(...)` + `<Suspense>`.
    3. Replace the external Google Fonts `<link>` tags in `frontend/index.html` with `@fontsource-variable/inter` and `@fontsource/newsreader` (enabling strict CSP `font-src 'self'`).

- [ ] **Step 18 — Refactor Monolithic Frontend Components & Targeted Data Refresh**
  - **Why it matters:**
    - `frontend/src/App.tsx` (961 lines) owns hash routing, all API fetches, 12+ modal states, and every mutation handler. Worse, `refreshAllCirculation()` (lines 333–340) refetches *everything* (all books, members, active/overdue/fine loans, holds, bookshelf, and notifications) after every single action.
    - Four other components have grown oversized (`BookFormModal.tsx` at 1,016 lines, `BooksPage.tsx` at 821 lines, `CirculationScannerModal.tsx` at 808 lines, `LoansPage.tsx` at 795 lines), slowing maintenance and testing.
  - **Exact location:** `frontend/src/App.tsx` (lines 333–340), `BookFormModal.tsx`, `BooksPage.tsx`, `CirculationScannerModal.tsx`, `LoansPage.tsx`.
  - **How to update:**
    1. Adopt TanStack Query (or domain-scoped data hooks) with targeted invalidation—settling a fine only invalidates loans/member details, not the entire catalog.
    2. Split modal state and sub-sections (`CopyInventorySection`, `LoanTable`, `ScannerCameraPanel`, `IsbnAutoFillSection`) into focused feature components.
    3. Consider migrating hash routes (`#books/123`) to `react-router-dom` clean URLs (`/books/123`).

- [ ] **Step 19 — Complete Public Website SEO & Real Library Contact Details**
  - **Why it matters:** `public-website/src/main.tsx` (lines 56–77) already updates `<title>`, `<meta name="description">`, `og:title`, and `og:description` for static routes, and production builds switch `robots` to `index,follow`. However:
    - `/discover/:id` (`Catalog.tsx` lines 127–182) uses generic fallback tags (`"Book details | Athenaeum"`) instead of the actual book title, author, and cover image.
    - There is no `og:image`, `<link rel="canonical">`, `JSON-LD` (`Library` / `Book`), or `sitemap.xml` referenced by `public-website/public/robots.txt`.
    - `/contact` (`Information.tsx` lines 219–242) only provides generic circulation-desk copy—no physical address, opening hours, holiday notices, phone number, or support email.
  - **Exact location:** `public-website/src/main.tsx`, `public-website/src/Catalog.tsx` (lines 127–182), `public-website/src/Information.tsx` (lines 219–242), `public-website/index.html`, `public-website/public/robots.txt`.
  - **How to update:**
    1. Set dynamic book title, author description, and `og:image` inside `BookDetails` once loaded, plus `<link rel="canonical">`.
    2. Inject `JSON-LD` (`Library` schema on Home, `Book` schema on `/discover/:id`).
    3. Add a default `og:image` and generate `sitemap.xml` referenced from `robots.txt`.
    4. Make library address, opening hours, holiday closures, phone, and support email configurable and display them in `/contact` and the footer.

---

### Phase 4 — Production Operations, DevOps & CI/CD Hardening

- [ ] **Step 20 — Harden Dockerfiles, `compose.production.yaml` & `backend/pom.xml`**
  - **Why it matters:**
    - `backend/Dockerfile` copies `src/` before building without an offline dependency layer (slowing rebuilds) and sets no JVM container memory limit (`-XX:MaxRAMPercentage`).
    - `frontend/Dockerfile` and `public-website/Dockerfile` use floating `nginx:alpine` tags and run Nginx as `root`.
    - `compose.production.yaml` lacks Docker log rotation (`max-size`/`max-file`) and container resource limits (`memory`/`cpus`).
    - `backend/pom.xml` (lines 14–28) contains empty placeholder XML tags (`<name/>`, `<description/>`, `<licenses>`, `<developers>`, `<scm>`).
  - **Exact location:** `backend/Dockerfile`, `frontend/Dockerfile`, `public-website/Dockerfile`, `compose.production.yaml`, `backend/pom.xml`.
  - **How to update:**
    1. In `backend/Dockerfile`, copy `pom.xml` first and run `mvn -B dependency:go-offline` before copying `src/`, and start Java with `-XX:MaxRAMPercentage=75.0 -XX:+ExitOnOutOfMemoryError`.
    2. Pin base images (`nginx:1.27-alpine`, `eclipse-temurin:21-jre-jammy`) and migrate Nginx containers to `nginxinc/nginx-unprivileged` where practical.
    3. Add `logging: driver: "json-file"` (`max-size: "10m"`, `max-file: "5"`) and `deploy.resources.limits` to every service in `compose.production.yaml`.
    4. Populate or remove empty placeholder tags in `backend/pom.xml`.

- [ ] **Step 21 — Add Observability (Structured Logs, Metrics & Alerting)**
  - **Why it matters:** Plain-text container logs make tracing a failed checkout or slow SMTP attempt across Nginx and Spring Boot difficult, and there are no Prometheus metrics or automated alerts.
  - **Exact location:** `backend/src/main/resources/application-production.properties`, `backend/pom.xml`, `compose.production.yaml`.
  - **How to update:**
    1. Enable Spring Boot structured JSON console logging (`logging.structured.format.console=ecs` or Logstash) and add an HTTP filter injecting a `requestId` into MDC.
    2. Add `micrometer-registry-prometheus` on an internal-only management port (blocked from public Nginx) tracking HikariCP pool saturation, HTTP 5xx rates, login rate-limit hits, and SMTP failures.
    3. Configure alerts for `/actuator/health/readiness` failures, 5xx spikes, disk usage >80%, and TLS certificate expiry <14 days.

- [ ] **Step 22 — Automate Encrypted Off-Host Backups, Restore Drills & TLS Renewal**
  - **Why it matters:** `docs/PRODUCTION.md` documents a solid manual `pg_dump -Fc` + `sha256sum` process, but manual backups get skipped—and on-host-only backups are lost if the host disk fails.
  - **Exact location:** `docs/PRODUCTION.md`, host automation (`scripts/` or host systemd/cron).
  - **How to update:**
    1. Script automated `pg_dump -Fc`, encrypt with `age` or `gpg`, upload to off-host object storage (S3 / Backblaze B2), and enforce retention (e.g., 14 daily / 8 weekly / 6 monthly).
    2. Schedule an automated monthly restore drill into a disposable PostgreSQL container running row-count and Flyway checks.
    3. Configure Certbot / `acme.sh` with a post-renewal hook running `nginx -t && nginx -s reload` inside the production `frontend` container.

- [ ] **Step 23 — Strengthen CI/CD Pipeline**
  - **Why it matters:** CI currently runs Maven verify, frontend checks, and Compose config syntax, but does not build Docker images, audit dependencies/containers for CVEs, or run browser E2E smoke tests against the container stack.
  - **Exact location:** `.github/workflows/ci.yml`, new `.github/dependabot.yml`.
  - **How to update:**
    1. Add Docker image build validation for `backend`, `frontend`, and `public-website`.
    2. Add `npm audit --audit-level=high`, `.github/dependabot.yml`, and Trivy filesystem/image vulnerability scanning.
    3. Add a Playwright E2E smoke job running against `compose.staging.yaml` on PRs to `main` to catch proxy, routing, and CSP regressions before merge.

---

### Phase 5 — Recommended Product & Feature Ideas (Make Athenaeum Stand Out)

These upgrades build cleanly onto your existing schema and "Paper, Ink & Forest" design system:

- [ ] **Step 24 — Immutable Staff Audit Log & Financial Accountability**
  - **Idea:** Record *who* performed every sensitive or financial action and *when*: fine payments and waivers (`fine_settled_by` on `loans`), member profile edits/deactivations, membership claim approvals/rejections, admin role/status/password resets, and book/copy deletions.
  - **Implementation:** Add an append-only `audit_logs` table (`id, actor_user_id, actor_email, action, entity_type, entity_id, summary, metadata_json, created_at`), write entries inside the same service transaction, and add a filterable **Audit Log** viewer + CSV export in `AdminUsersPage` for `ADMIN` users.

- [ ] **Step 25 — Printable Copy Spine Labels & Upgraded Member Cards**
  - **Idea:** `MyBookshelfPage.tsx` (lines 198–230) and `MembersPage.tsx` *already* display a scannable Member QR Pass (`QrCodeCanvas.tsx`), and `BookDetailModal.tsx` already displays a title QR. Next high-value additions:
    - **"Print Barcode Labels" in `BookDetailModal`:** Generate a print-friendly (`@media print`) sticker sheet of physical copy barcodes (`CPY-0001-01`), call numbers, shelf locations, and titles to stick onto physical book spines and inside covers.
    - **Upgraded Member Pass:** Add a **Code-128 1D barcode** option (compatible with standard USB laser desk scanners), a high-contrast fullscreen brightness mode on mobile, and a printable physical library card layout in `MembersPage`.

- [ ] **Step 26 — Book Archiving (Soft Delete), Cover Image Upload & Bulk CSV Import/Export**
  - **Idea:**
    - Books with historical loans currently cannot be deleted due to foreign-key protection, leaving retired/weeded books visible forever. Add `archived` (`boolean`) + `archived_at` columns so librarians can retire titles out of public discovery while keeping loan/fine history intact.
    - Add **local/object-storage cover upload** (size/MIME-validated PNG/JPEG/WebP) as an option in `BookFormModal` for local publications missing from Open Library / Google Books.
    - Add **CSV Bulk Import** (with validation preview + automatic ISBN lookup via `IsbnLookupService`) for fast catalog and member onboarding, plus **CSV Export** for catalog, overdue loans, and fine ledgers.

- [ ] **Step 27 — Staff Analytics Dashboard & Operational Reports**
  - **Idea:** Add a **Reports** tab for librarians and admins with actionable library insights:
    - Daily/monthly checkout and return trends.
    - Most borrowed titles and top categories.
    - Overdue aging breakdown (`1–7 days`, `8–30 days`, `30+ days`).
    - Fine ledger summary (`Assessed`, `Collected`, `Waived`, `Outstanding` over custom date ranges).
    - Average hold wait duration and **zero-circulation ("dusty shelf") titles** to help staff curate or weed shelves.

- [ ] **Step 28 — Centralized Library Policy Settings & Public Policy Sync**
  - **Idea:** Loan duration (`14` days in `LoanService.java` line 242), max renewals (`2`) & renewal extension (`14` days in `Loan.java` lines 12–13), and hold pickup window (`3` days in `Hold.java` line 12) are currently hardcoded constants—while `CirculationPolicyProperties` only reads env vars at startup and `public-website/src/Information.tsx` duplicates those numbers in static text.
  - **Implementation:** Store editable policies in a `library_settings` table, expose an `ADMIN`-only **Library Policy** panel in `AdminUsersPage` (loan days, max renewals, pickup window, max active loans, daily fine rate, fine block threshold), and serve a public read-only `GET /api/policy` endpoint so `frontend` and `public-website` (`/how-it-works`, `/faq`) always reflect live rules.

- [ ] **Step 29 — Richer Catalog Metadata, Curated Shelves & Patron Discovery**
  - **Idea:**
    - **Richer Catalog Metadata:** Store `description` (synopsis), `language`, `page_count`, and `subjects`, auto-populated by `IsbnLookupService` and rendered cleanly on `BookDetailModal` and `public-website` `BookDetails`.
    - **Curated Public Shelves:** Add *"Most Popular This Month"* and *"Librarian Picks"* shelves alongside *"New to the shelves"* on `public-website/src/Home.tsx`.
    - **Optional Patron Lists & Reviews:** Allow verified members to leave moderated reviews/star ratings or share public reading lists.

- [ ] **Step 30 — Patron Notification Preferences, Branded HTML Emails & Calendar Due Reminders**
  - **Idea:**
    - Let readers opt in/out of non-security email categories (`Hold ready`, `Due soon`, `Overdue`, `Suggested book added`) in `My Bookshelf`, while keeping verification and password-reset emails mandatory.
    - Upgrade plain-text `SimpleMailMessage` emails (`RegistrationMail`, `NotificationService`) to clean multipart HTML + plain-text templates matching Athenaeum's typography and clear call-to-action buttons.
    - Add a **"Add due date to calendar (.ics)"** download action on active loans in `My Bookshelf`.

- [ ] **Step 31 — Rapid Batch-Return Mode & Self-Checkout Kiosk Mode**
  - **Idea:**
    - **Batch-Return Desk Mode:** Add a continuous scan-to-return queue in `CirculationScannerModal` so librarians returning a book drop stack can scan 20 books back-to-back without dismissing dialogs, showing clear instant banners (`"HOLD READY — Place on Pickup Shelf for [Member]"` or `"FINE ASSESSED: $2.50"`).
    - **Walk-in Self-Checkout Kiosk Mode (Optional):** A simplified, auto-resetting tablet mode where patrons scan their Member QR Pass + book barcode at an in-library station and auto-log out after 30 seconds of inactivity.

- [ ] **Step 32 — Installable PWA (Offline Member Card) & Multi-Branch Readiness**
  - **Idea:**
    - **Offline-Ready PWA:** Add a Web App Manifest (`manifest.webmanifest`) + lightweight service worker caching the member app shell and the signed-in reader's Member QR Pass so patrons can pull up their library card at the desk even in low-signal basements.
    - **Multi-Branch Readiness (If Expanding):** Before data grows across multiple buildings, plan a clean `branches` table (`branch_id` on `book_copies`, `holds`, and default branch on `members`) so holds and desk inventory can route per location.

---

## 4. Recommended Execution Roadmap

| Milestone | Steps Included | Goal |
| --- | --- | --- |
| **1. Before Launch (Must Do First)** | **Phase 0 (Steps 1–6)** | Fix all 6 launch blockers, merge `feature/update-readme` to `main`, provision TLS/DNS/SMTP & first admin |
| **2. Week-1 Security & Circulation Polish** | **Phase 1 (Steps 7–11)** | Harden sessions, finish claim/suggestion workflows, fix circulation/lock/delete edge cases, add async mail outbox |
| **3. Before Scaling (>500 Books/Members)** | **Phase 2 (Steps 12–15)** | Remove N+1 queries, make `GET` endpoints read-only, add server pagination/DTOs, add partial indexes & scheduler locks |
| **4. Maintainability, SEO & Ops** | **Phases 3–4 (Steps 16–23)** | Enforce `frontend` ESLint, self-host fonts, modularize huge TSX files, upgrade SEO, automate off-host backups & monitoring |
| **5. High-Impact Product Upgrades** | **Phase 5 (Steps 24–32)** | Audit log, spine labels, soft delete & CSV tools, reports dashboard, live policy sync, rich metadata, batch returns & PWA |

### Top 5 Highest-ROI Quick Wins to Start With Today
1. **Fix `ChangePasswordModal` session handling (Step 1)** — prevents immediate user lockouts after password updates (~30 mins).
2. **Clean `"Spring Boot ... port 8080"` error leaks (Step 4)** and **strip `:443` in `RegistrationMail` (Step 3)** — fast wins with high user trust impact (~30 mins).
3. **Harden `deploy/production.nginx.conf.template` (Step 2)** — closes HSTS, CSP, gzip, HTTP redirect, and header duplication in one config edit (~1 hr).
4. **Ship self-service Forgot Password (Step 5)** — eliminates manual admin password resets (~half day).
5. **Add ESLint to `frontend/` + drop unused `healthApi.ts` (Step 16)** — stops bugs from bypassing CI silently (~1 hr).
