# P0 stabilization
## Step 01 — Implemented and locally verified
- [x] Confirmed from source that SignInModal → AuthContext → POST /api/auth/register → AccountService.registerMember saves an enabled user. MemberService.ensureMemberForEmail finds the offline profile by email and attaches it. AuthController immediately authenticates and returns a JWT. Later portal access also calls this resolver.
- [x] Confirmed V9 is the last migration. V8 already enforces a unique account link. Existing links have no ownership verification provenance.
- [x] Replace immediate account creation with verified registration and staff approval.
- [x] Verify PostgreSQL integrity, authentication UI and infrastructure.
- [x] Record release decision.

Release decision and historical-link review requirements are in the [Step 01 report](P0_STEP_01_REGISTRATION_SECURITY_REPORT.md).
