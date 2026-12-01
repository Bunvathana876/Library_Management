# P0 Step 01 — Registration and member identity

## Decision

**The original finding was confirmed. GO for isolated acceptance testing. NO-GO for public registration on the existing production dataset until the library reviews historical account links and configures its delivery and identity-check procedures.** The application fix protects new registrations. The source data cannot establish who controlled a mailbox when a historical link was created.

## Findings recorded before implementation

The inspected branch contained the Spring Boot API, PostgreSQL with Flyway V1–V9, the React member application and the refined public website. Its worktree was clean. The public site's join link opened the existing registration dialog. The old dialog sent a name, email and password. AccountService saved an enabled MEMBER login and asked MemberService to find or create a profile. The resolver used an email match when it found no stable account link. AuthController then authenticated the new credentials and issued a JWT in the registration response.

The same resolver was reachable during authenticated profile access. Some ownership checks also compared member email strings, and inbox queries included historical notices with no recipient member ID. Fixing only the registration button would have left those assumptions in place.

## New membership lifecycle

1. A reader supplies an email address. The API validates it and accepts a verification request. The pending identity is a separate registration record. It has no login, borrower ID, role or JWT.
2. The reader opens the emailed link and chooses a name and password. Choosing the password here prevents the initial requester from preselecting the eventual owner's credentials. Opening the page alone does not consume the token.
3. If the address has no existing member or account, one transaction creates the MEMBER login, new member, unique account link and activation record. The reader signs in through the normal login endpoint.
4. If an offline member exists, successful verification creates a seven-day claim on that specific member ID. Its stored credential is a BCrypt hash. Staff see the submitted name, address, member ID and claim ID. The pending applicant still cannot authenticate.
5. A librarian or administrator checks the applicant in person against identification and independently held membership evidence. At **Members → Membership activation requests**, the reviewer checks the member ID, confirms the identity check and approves. The API locks and rechecks the claim, staff account and profile. It records the approving staff ID, activation time, email verification time and action. Staff tell the reader when to sign in. If evidence conflicts, leave the claim unapproved and resolve the discrepancy through the desk.
6. If an active or disabled account already exists, verification directs the reader to existing-account sign-in. It leaves the password, role, enabled state and member link intact.

The initial response is the same for active accounts, offline profiles and new addresses. Duplicate requests reuse a live challenge. An explicit resend can replace it after one minute. A verified applicant can start again if a claim expires. An unverified requester cannot reserve a login or choose the final password.

## Database and security concepts

An **AppUser** holds login credentials and permissions. A **Member** holds the borrowing identity that loans, fines, holds and notices reference. The unique foreign key introduced in V8 lets one member point to one account. The new flow attaches the account to the existing row after approval, so the original member ID and all its history survive.

**Flyway V10** adds four tables for pending challenges, verified claims, activation audit and rate-limit counters. It adds no verification backfill and changes no existing IDs or records. V1–V9 remain intact. Existing enabled users retain their logins and existing links. A historical email-only notification with no stable recipient link remains stored but is excluded from the member inbox. An unlinked legacy login whose address collides with an offline member now requires desk resolution. Operators must independently reconcile such records. An inactive borrower profile and a disabled login retain their existing separate meanings.

A Spring **transaction** commits related changes together. PostgreSQL takes a transaction-scoped advisory lock on the normalized email even before an account row exists. A conditional token delete and row locks serialize verification and approval. Unique email, claim and member-account constraints provide a final database check. A competing transaction can fail or require a retry without partially creating an identity.

Java's **SecureRandom** generates 32 random bytes. Only the SHA-256 digest is stored. The link carries the URL-safe secret in the fragment, which stays out of the HTTP request URL. The member app removes it from the address bar and submits it in a verification POST body. Tokens last 30 minutes and are consumed once. A resend invalidates the previous token. Passwords use BCrypt, which is intentionally expensive to compute. A digest of a high-entropy verification secret and a password hash serve different purposes.

**Spring Security** controls who can call the staff endpoints. Approval also rechecks the staff role and enabled account inside the transaction. Pending applicants have no AppUser from which the login or JWT service can issue an authorized session. Existing token revocation still applies to disabled accounts. Renewals, member hold cancellation and notification reads now rely on the linked account identity.

Registration and resend share limits of five requests per normalized address and thirty per peer address per fifteen-minute window. Verification allows forty validated requests per peer in the same period. Counters commit independently of token transactions. The member Nginx proxy overwrites forwarded client IPs. A shared proxy or NAT can make multiple readers share a quota. Review the trusted proxy configuration for the actual deployment.

## API and interface

| Operation | Result |
| --- | --- |
| POST /api/auth/register or /api/auth/resend, with email | 202, empty response. A recent challenge can be reused. SMTP failure on a required send returns 503 and rolls back the token change. |
| POST /api/auth/verify, with token, fullName and password | ACTIVE, STAFF_APPROVAL or SIGN_IN. Invalid, expired or consumed challenges cannot activate an account. |
| GET /api/membership-claims | Staff-only list of live verified claims. Password hashes and verification tokens are excluded. |
| POST /api/membership-claims/{id}/approve, with identityChecked set to true | 204 on approval. A stale claim, changed profile, inactive profile or insufficient authority prevents activation. |
| POST /api/auth/login | Existing password login and JWT response following activation. |

The member dialog now handles registration submission, verification instructions, resend and transport errors. The verification form handles malformed and expired links, active accounts and the staff-review outcome. Same-tab fragment navigation and direct entry both work. The public website retains the original join and login destinations and explains the new process.

## Verification

| Suite or check | Before | After |
| --- | ---: | ---: |
| Backend Maven verify | 93 passed | 100 passed |
| Management frontend unit tests | 40 passed | 45 passed |
| Public website unit tests | 8 passed | 8 passed |
| Total | 141 passed | 153 passed |

Management TypeScript checking and its production build passed. Public website TypeScript checking, ESLint and its production build passed. Both Compose configurations validated. Full-context backend tests used isolated PostgreSQL Testcontainers. Flyway tested a fresh installation, populated historical data through V10, checksum validation, unique constraints, no synthetic verification records and restart safety.

RegistrationLifecycleTest covers duplicate and concurrent registration, denied pre-verification login and JWT issuance, active-account preservation, hash storage, token replacement, expiry, invalid input, replay and concurrent consumption. It also covers staff-only claim access, explicit confirmation, simultaneous approval, retention of notifications, holds and paid loan history, unlinked notification privacy and HTTP rate limits. The existing lifecycle, revocation, identity, circulation and migration suites ran alongside it. RegistrationMailTest checks missing and failed delivery transports. Frontend tests cover submission, resend, verification outcomes, malformed/expired links and the preserved explicit checkout confirmation.

A separate loopback Compose project with a fresh PostgreSQL volume and Mailpit exercised actual SMTP and the browser. A new reader registered, opened the received link in the existing tab, verified ownership and signed in. For an offline fixture, a librarian opened the real pending queue, confirmed identity, approved the claim and the reader could then sign in. The smoke test exposed and prompted a fix for same-tab fragment handling. Local SMTP acceptance does not establish external inbox delivery.

## Manual acceptance

Use an isolated environment with a separate database volume. In local Compose, enable the mail profile, set `LIBRARY_EMAIL_ENABLED=true`, set `SPRING_MAIL_HOST=mailpit` and set `LIBRARY_MEMBER_APP_URL` to the trusted member application URL. The URL must use HTTPS or loopback HTTP. Production must use the intended HTTPS origin. A host-run backend can use localhost to reach a published Mailpit port. Keep Mailpit restricted to local QA.

1. Open the public join link, enter a fresh test address and check its Mailpit message. Verify the form uses the configured member origin. Choose a password and sign in. Confirm the new bookshelf is empty.
2. Create an offline test member at the desk. Register and verify its address. Confirm the applicant sees the desk instructions and cannot sign in yet.
3. Review the claim as authorized staff, check independent identity evidence and approve it. Sign in as that reader and compare the member ID and history with the desk record.
4. Request another verification link, allow the resend cooldown to pass and request a replacement. Confirm the current link works once. Use an isolated test clock or database fixture for expiry testing. Run the PostgreSQL suite for the race and privacy checks.

## Files and handoff

- **New backend files** include RegistrationController, RegistrationService, RegistrationLimits, RegistrationMail and V10__verified_registration.sql. New tests include RegistrationLifecycleTest, RegistrationMailTest and TestRegistrationMail.
- **Updated backend files** include AuthController, RegisterRequest, AccountService, MemberService, Member, SecurityConfig, LoanService, HoldService, NotificationRepository and application.properties. Existing checkout, identity, security, migration, notification, loan and hold fixtures now exercise the verified or explicitly linked paths.
- **Management frontend** adds VerifyRegistration, MembershipClaims and verification-state tests. Changes cover main.tsx, SignInModal, AuthContext, authApi, types/api, MembersPage, the member checkout tests and Nginx.
- **Configuration and guidance** cover compose.yaml, .env.example, the root README, public website membership copy and README, the P0 checklist, roadmap and handoff.

**Release blockers.** Historical V8 backfills and pre-fix registrations lack trustworthy evidence of ownership. Staff should reconcile those links against independently held records and handle disputed links before public enablement. Confirm production SMTP, the trusted member origin and the desk approval procedure. Do not blanket-verify or silently deactivate existing users. Registration mail is synchronous and depends on SMTP availability. Acceptance by an SMTP relay cannot guarantee delivery. Expired challenges, claims and rate-limit rows are pruned during subsequent requests. Production request-body logging must exclude credentials and verification secrets.

The prior audit's separate JWT issuance race, Vitest dependency work and CI changes remain follow-up tasks. The review branch is `feature/stabilization-ci-parity`, created from the current creative refinement branch. Changes are uncommitted. No development database reset, push, merge or public deployment occurred.

Suggested commit message is `fix: verify reader registration and require staff approval for historical memberships`.
