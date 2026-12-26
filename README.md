# 📚 Library Management System

[![Java](https://img.shields.io/badge/Java-21-orange.svg?logo=openjdk)](https://openjdk.org/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-4.2.0-brightgreen.svg?logo=springboot)](https://spring.io/projects/spring-boot)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8%2B-blue.svg?logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.3%2B-purple.svg?logo=vite)](https://vitejs.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-336791.svg?logo=postgresql)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED.svg?logo=docker)](https://www.docker.com/)
[![CI](https://github.com/Bunvathana876/Library_Management/actions/workflows/ci.yml/badge.svg)](https://github.com/Bunvathana876/Library_Management/actions)

A full-stack **Athenaeum Library Management System** combining a **Spring Boot 4.2 / Java 21** REST API, a **React 19 + TypeScript** member and staff application (`frontend/`), and the **Athenaeum** public visitor website (`public-website/`).

The platform supports multi-copy book catalogs, email-verified member registration, self-service password reset, physical circulation workflows (loans, renewals, FIFO holds, fines, barcode/QR scanning), personal reading lists and book suggestions, encrypted queued SMTP delivery, rotating HttpOnly refresh sessions, automated Flyway database migrations (`V1–V17`), structured ECS JSON observability + internal Prometheus metrics, hardened HTTPS Nginx production routing, and role-based JWT security.

---

## 📑 Table of Contents

- [Overview & Architecture](#-overview--architecture)
- [Folder Structure](#-folder-structure)
- [Key Features](#-key-features)
- [Tech Stack](#-tech-stack)
- [Quickstart Guide](#-quickstart-guide)
  - [Prerequisites](#prerequisites)
  - [1. Environment Setup](#1-environment-setup)
  - [2. Option A: Run Full Stack with Docker Compose (Fastest)](#2-option-a-run-full-stack-with-docker-compose-fastest)
  - [3. Option B: Run for Local Development (Hot Reloading)](#3-option-b-run-for-local-development-hot-reloading)
- [Default Admin Credentials](#-default-admin-credentials)
- [REST API Reference](#-rest-api-reference)
- [Testing & Quality Assurance](#-testing--quality-assurance)
- [Production & Staging Deployment](#production--staging-deployment)
- [Configuration & Environment Variables](#configuration--environment-variables)
- [CI/CD Pipeline](#-cicd-pipeline)

---

## 🏛 Overview & Architecture

The project has three application workspaces:
- **`public-website/`**: The Athenaeum visitor website featuring a warm editorial reading-room layout, live public book discovery, subject browsing, category shelves, dynamic per-book/library SEO (`og:image`, canonical links, JSON-LD, `sitemap.xml`), configurable library contact details, reader guides, and direct links into the member application. Start it with `docker compose up -d --build frontend public-website` and open `http://localhost:3200`. See [the public website guide](public-website/README.md).
- **`backend/`**: Spring Boot 4.2 REST service handling business logic, PostgreSQL persistence with N+1-free `@EntityGraph`/batched queries and read-only `GET` paths, Flyway migrations (`V1–V17`), PostgreSQL advisory locks for scheduled jobs & suggestions, AES-GCM encrypted queued SMTP delivery, HMAC-bucketed rate limiting (`Retry-After`), ECS JSON structured logs + `X-Request-Id` correlation + internal-only Prometheus metrics, and rotating refresh-cookie + HS256 JWT security.
- **`frontend/`**: React 19 Single Page Application for readers, librarians, and administrators, built with Vite, TypeScript, ESLint, `ErrorBoundary` recovery, `React.lazy` route splitting, self-hosted fonts (`font-src 'self'`), and accessible CSS design tokens.

```text
Public Website (:3200)                   Member & Staff SPA (:3000 / :5173)
   │  Read-only catalog reads               │  Discover, Bookshelf, Circulation Desk & Admin UI
   └──────────────┬─────────────────────────┘
                  ▼
Vite Reverse Proxy (Local Dev) / Hardened Nginx Edge (Staging & Production)
   │  Forwards /api/* and /actuator/health on the same origin (HTTPS, HSTS, strict CSP, gzip)
   ▼
Spring Boot REST API (http://127.0.0.1:8080)
   │  HS256 JWT validation + token_version revocation + PostgreSQL rate limits (login & reset)
   │  Enforces RBAC, circulation locks, loan limits, holds, and fine rules
   ▼
PostgreSQL 17 Database (127.0.0.1:5545 or Docker internal :5432)
   │   Flyway versioned schema migrations (V1–V17)
```

> **Note on CORS**: Because Vite (in development) and Nginx (in staging/production) proxy `/api` and `/actuator` requests on the same origin, no wildcard CORS configuration is required.

---

## 📂 Folder Structure

```text
library-management/
├── backend/                              # Spring Boot 4.2 REST API
│   ├── src/
│   │   ├── main/java/com/library/management/
│   │   │   ├── config/                   # SecurityConfig, JwtConfig, LocalAdminBootstrap, CirculationPolicyProperties, TimeConfiguration
│   │   │   ├── controller/               # Auth, Registration/Claims, AdminAccount, AdminJobs, Book, IsbnLookup, Member, MemberPortal, Loan, Hold, Notification, BookSuggestion
│   │   │   ├── dto/                      # Java records for request validation & responses (incl. ForgotPassword & CompletePasswordReset)
│   │   │   ├── exception/                # Global RFC 7807 / RFC 9457 ProblemDetail handler
│   │   │   ├── model/                    # JPA entities: Book, BookCopy, Member, Loan, Hold, Notification, AppUser
│   │   │   ├── repository/               # Spring Data JPA repositories
│   │   │   └── service/                  # Business logic, PasswordResetService, PasswordResetLimits, LoginLimits, RegistrationMail, transactional locking & scheduled jobs
│   │   ├── main/resources/
│   │   │   ├── application.properties    # Base configuration + .env auto-loader
│   │   │   ├── application-local.properties
│   │   │   ├── application-staging.properties
│   │   │   ├── application-production.properties
│   │   │   └── db/migration/             # Flyway SQL migrations (V1–V17)
│   │   └── test/                         # JUnit 5 unit tests & Testcontainers PostgreSQL integration/lifecycle tests
│   ├── Dockerfile                        # Multi-stage Temurin 21 container image
│   ├── pom.xml                           # Maven project dependencies
│   └── mvnw / mvnw.cmd                   # Maven Wrapper executables
│
├── frontend/                             # React 19 + TypeScript + Vite Member & Staff SPA
│   ├── public/                           # Static assets, favicon, robots.txt & CSP-safe theme-init.js
│   ├── src/
│   │   ├── api/                          # Typed API clients matching Spring controllers
│   │   ├── components/
│   │   │   ├── forms/                    # SignIn, VerifyRegistration, ResetPassword, ChangePassword, BookForm, BookDetail, BorrowBook, MemberBorrow, CirculationScanner, IsbnBarcodeScanner, MemberForm, MemberHistoryDrawer, MembershipClaims, BookSuggestions
│   │   │   ├── layout/                   # Sidebar, TopBar, BottomNav
│   │   │   └── ui/                       # ModalDialog, ConfirmDialog, BookCoverImage, NotificationBell, QrCodeCanvas, ToastRegion
│   │   ├── context/                      # AuthContext (JWT session & ?auth= deep links), ThemeContext, ToastContext
│   │   ├── pages/                        # Overview (Discover / Desk), Books, MyBookshelf, Loans, Members, AdminUsers
│   │   ├── styles/                       # Warm-sandstone editorial tokens, light/dark themes, layout & component CSS
│   │   ├── types/                        # TypeScript types reflecting Java DTO records
│   │   └── utils/                        # Temporal PlainDate helpers, password policy, barcode parsing, role checks, validation
│   ├── nginx.conf                        # Hardened SPA reverse-proxy configuration (CSP, Permissions-Policy, gzip)
│   └── vite.config.ts                    # Vite dev server with /api and /actuator proxy
│
├── public-website/                       # Athenaeum Public Visitor Website
│   ├── public/                           # Responsive WebP photos, credits, favicon & robots.txt
│   ├── src/                              # Home, Catalog (Discover & BookDetails), Information, Shelf, catalogApi, MemberLinks, memberAppUrl
│   ├── tests/                            # Vitest catalog, discovery, page render, indexing & security-header regression tests
│   ├── Dockerfile                        # Multi-stage static + Nginx image
│   ├── nginx.conf                        # Read-only /api/books proxy + SPA routing
│   └── vite.config.ts                    # Vite dev server on :3200 with /api proxy
│
├── deploy/                               # Hardened HTTPS Nginx template (production.nginx.conf.template)
├── docs/                                 # Production/staging runbooks, readiness checklist (update.md) & verification reports
├── scripts/                              # Ops automation (backup_db.sh, restore_drill.sh, renew_tls.sh) & staging_smoke.py
├── .github/dependabot.yml                # Weekly Maven, npm, Docker & GitHub Actions update checks
├── .github/workflows/ci.yml              # GitHub Actions CI (backend, frontend + public-website lint/audit/tests, Compose, Docker builds)
├── .env.example                          # Template for local and production environment variables
├── compose.yaml                          # Local full-stack Docker Compose (db, api, frontend, public-website, optional mailpit)
├── compose.staging.yaml                  # Isolated production-profile staging Compose stack
├── compose.production.yaml               # Standalone HTTPS production Compose stack
└── README.md                             # Project documentation
```

---

## ✨ Key Features

- **🌐 Athenaeum Public Website (`public-website/`)**:
  - Dedicated visitor experience matching the warm-sandstone editorial visual system, with live catalog discovery (`/discover`), floating pill search & subject filtering, Book Category shelves on Home, title availability details, and borrowing guides/FAQs linking cleanly into the member application.

- **📖 Multi-Copy Book Catalog, Discovery & Shelf Locations**:
  - Cover-led **Discover** view with a floating white pill search bar (inline category selector + instant search), 4-column **Book Recommendations**, and interactive **Book Category** pedestal shelves.
  - Full CRUD on catalog titles (`title`, `author`, `isbn`, `publicationYear`, `publisher`, `category`, `shelfLocation`, `coverUrl`) and physical copy inventory tracking (`book_copies` with barcodes like `CPY-0001-01`, statuses `AVAILABLE`, `LOANED`, `ON_HOLD`, `DAMAGED`, `LOST`).
  - **Instant ISBN Auto-Fill (Open Library API + optional Google Books fallback)**: Typing, pasting, or scanning an ISBN pulls verified metadata and cover artwork.
  - Real-time search and faceted filtering by availability, category, publication year, sort order, and grid/list views.

- **👥 Verified Registration, Forgot Password & Account Management**:
  - Email-verified member self-registration (`POST /api/auth/register`, `POST /api/auth/resend`, `POST /api/auth/verify`), staff review/approval for claims matching existing offline borrower records (`/api/membership-claims`), and self-service password updates (`POST /api/auth/change-password`, cleanly signing out stale sessions on rotation).
  - **Self-Service "Forgot Password" Flow (`V14`)**: Non-enumerating `POST /api/auth/forgot-password` (`202 Accepted` unconditionally), HMAC-SHA256 IP and account rate limiting, 32-byte `SecureRandom` tokens stored only as SHA-256 hashes with a 30-minute expiry, `#reset=<token>` frontend recovery page with live password strength & UTF-8 byte counter, immediate `token_version` rotation on completion, and strict enforcement that disabled accounts are never re-enabled.
  - Normalized production email URLs automatically strip default `:443` / `:80` ports on both `#verify=` and `#reset=` links.
  - Staff member directory with phone/notes, edit profile, active/inactive status toggle, safe deletion checks, standing indicators, and a **Patron Standing & History Drawer**.
  - Admin controls in **Staff & Accounts** to enable/disable accounts, reassign `LIBRARIAN`/`MEMBER` roles, reset passwords, and trigger scheduled reminder jobs manually.

- **🔁 Borrowing Limits, Overdue Fines & Camera Scanner**:
  - Configurable borrowing limit (default `5` active loans), automatic `$0.50/day` overdue fine accrual & return assessment, circulation desk **Fines & Standing** ledger (`Mark Paid` / `Waive`), and checkout/renewal blocks when unpaid fines reach `$10.00`.
  - **Loan Renewals (+14 Days)** up to 2 times unless blocked by overdue status, active holds, or unpaid fines.
  - **Camera Barcode & QR Code Scanner** supporting ISBN barcodes, `CAT-xxxx`, `CPY-xxxx-xx`, `MEM-xxxx`, and `LOAN-xxxx`.
  - **Reservations & Holds Queue**: FIFO waiting queue with automatic desk promotion (`READY_FOR_PICKUP`, 3-day pickup window).

- **📚 Member Self-Service Portal ("My Bookshelf") & Notifications**:
  - Personalized member portal with self-service book checkout (`POST /api/me/loans`), active loans, due-date countdowns, unpaid fines & standing alerts, `+14d` renewals, hold queue status, return history, scannable Member QR pass (`MEM-xxxx`), personal **Want to Read** list (`/api/me/want-to-read`), and **Suggest a Book** (`/api/me/book-suggestions`).
  - **Scheduled Jobs & Notification Center**: `@Scheduled` jobs for nightly ready-hold expiration (`02:00`) and daily due-soon/overdue alerts (`08:00`), surfaced via a top-bar notification bell popover and optional SMTP / Mailpit email alerts.

- **🛡️ Authentication, Rate Limiting & Edge Hardening**:
  - Short-lived 15-minute HS256 JWT access tokens held in browser memory (`Authorization: Bearer <token>`) paired with rotating 7-day `HttpOnly; SameSite=Strict` refresh session cookies (`V16`), immediate server-side `token_version` revocation on password/status/role changes, and PostgreSQL-backed HMAC-SHA256 rate limiting with `Retry-After` headers for logins (`V13`), registration, and password resets (`V14`).
  - Durable AES-GCM encrypted email outbox (`V15`) decoupling SMTP delivery from database transactions and HTTP request threads with exponential retry backoff.
  - Hardened production Nginx configuration with HTTP → HTTPS redirect, `http2`, TLS session caching, `Strict-Transport-Security`, strict `Content-Security-Policy` (zero inline scripts via external `/theme-init.js`), `Permissions-Policy`, and `gzip`.
  - Three user roles:
    - `MEMBER`: Browse the catalog, borrow available books, place holds, manage `My Bookshelf`, save Want to Read items, and submit book suggestions.
    - `LIBRARIAN`: Manage books, physical copies, members, membership claims, book suggestions, loans, holds, and fines.
    - `ADMIN`: Full system access, including managing librarian/member login accounts and triggering maintenance jobs.
  - Automatic initial admin bootstrap runs only under `SPRING_PROFILES_ACTIVE=local` (production requires operator-reviewed provisioning; see [docs/PRODUCTION.md](docs/PRODUCTION.md)).

- **🎨 Warm Editorial & Accessible UI**:
  - Crisp white workspace & left sidebar with circular coral/neutral icon badges, curved two-tone warm-sandstone hero bands, deep forest green actions, and harmonized light/dark theme switching.
  - Accessible native `<dialog>` wrappers with keyboard navigation (Esc, focus containment), clean user-facing error copy without internal stack leaks, non-blocking HTML `popover="manual"` toast notifications, and responsive desktop/tablet/mobile layouts.

- **🧪 Comprehensive Automated Testing**:
  - Spring Boot 4.2 unit, controller slice, concurrency, query-performance (Hibernate `Statistics`), Flyway migration (`V1–V17`), security, and lifecycle tests using **Testcontainers** with real PostgreSQL 17 instances.
  - Vitest + TypeScript + ESLint coverage across all pages, forms, workflows, ErrorBoundaries, SEO metadata, and security headers in both `frontend/` and `public-website/`.
  - RFC 7807 / RFC 9457 `ProblemDetail` standard error responses.

---

## 🛠 Tech Stack

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Backend Framework** | Spring Boot | 4.2.0 | Core enterprise REST API framework |
| **Language** | Java | 21 (LTS) | Modern language features (Records, Pattern Matching) |
| **Security** | Spring Security & OAuth2 Resource Server | Managed by Spring Boot 4.2 | Stateless JWT auth, token revocation, and RBAC |
| **Database** | PostgreSQL | 17 | Relational persistence with foreign key integrity |
| **Migrations** | Flyway | Managed by Spring Boot 4.2 | Version-controlled SQL database migrations (`V1–V17`) |
| **Testing (Backend)** | JUnit 5 & Testcontainers | Managed by Spring Boot 4.2 | Unit tests & real containerized PostgreSQL tests |
| **Frontend Framework** | React | 19.1 (`frontend`) / 19.3 (`public-website`) | Component-based interactive UI |
| **Language** | TypeScript | 5.8 (`frontend`) / 5.9 (`public-website`) | Full type safety matching backend DTOs |
| **Build Tool** | Vite | 6.3 (`frontend`) / 6.4 (`public-website`) | Fast development server and optimized bundle builder |
| **Public Routing & Lint** | React Router / ESLint | 7.x / 10.x (`public-website`) | Visitor client-side routing and static lint checks |
| **Icons & Polyfills** | Lucide React / Temporal | Latest | UI iconography & ISO calendar date handling |
| **Unit Testing (UI)** | Vitest | 5.1 (`frontend` & `public-website`) | Unit, component, workflow & header regression testing |
| **Containers** | Docker & Docker Compose | Latest | Containerization for Public Website, Frontend, API, and Database |

---

## 🚀 Quickstart Guide

### Prerequisites
Make sure you have the following installed on your system:
- **Java 21 JDK** (e.g. Eclipse Temurin 21)
- **Node.js 24 LTS** and **npm**
- **Docker** and **Docker Compose**

---

### 1. Environment Setup

Clone the repository and create your local `.env` configuration file from the template:

```bash
git clone https://github.com/Bunvathana876/Library_Management.git
cd Library_Management
cp .env.example .env
```

Open `.env` and fill in your values. For the JWT secret, generate a secure 256-bit base64-encoded string:

```bash
# Generate a secure 32-byte (256-bit) secret on macOS / Linux:
openssl rand -base64 32
```

Sample `.env` file:
```ini
# PostgreSQL credentials
LIBRARY_DB_PASSWORD=your_secure_db_password

# Spring Boot profiles and JWT signing secret
SPRING_PROFILES_ACTIVE=local
LIBRARY_JWT_SECRET_BASE64=your_generated_base64_secret_here

# Initial administrator bootstrap credentials (local profile only)
LIBRARY_ADMIN_EMAIL=admin@example.invalid
LIBRARY_ADMIN_PASSWORD=change-me-admin-password
```

---

### 2. Option A: Run Full Stack with Docker Compose (Fastest)

To launch the complete system (PostgreSQL database, Spring Boot API, Member/Staff frontend, and Athenaeum public website):

```bash
# Build and start all core services in the background
docker compose up -d --build
```

- **Athenaeum Public Website**: [http://localhost:3200](http://localhost:3200) (override port via `PUBLIC_WEBSITE_PORT`)
- **Member & Staff Web UI**: [http://127.0.0.1:3000](http://127.0.0.1:3000)
- **Spring Boot REST API**: [http://127.0.0.1:8080](http://127.0.0.1:8080)
- **Actuator Health**: [http://127.0.0.1:8080/actuator/health](http://127.0.0.1:8080/actuator/health)
- **PostgreSQL Database**: `127.0.0.1:5545` (internal `5432`)

To test email-verified registration, password reset emails, and notification emails locally, enable `LIBRARY_EMAIL_ENABLED=true` in `.env` and start the optional Mailpit service (`http://127.0.0.1:8025` web inbox, SMTP port `1025`):

```bash
docker compose --profile mail up -d --build
```

---

### 3. Option B: Run for Local Development (Hot Reloading)

If you are developing backend or frontend features locally:

#### Step 1: Start only PostgreSQL in Docker
```bash
docker compose up -d db
```
*(PostgreSQL runs on port `127.0.0.1:5545`)*

#### Step 2: Start Spring Boot REST API
```bash
cd backend
./mvnw spring-boot:run
```
*(The backend API starts on port `127.0.0.1:8080`)*

Verify that the backend is healthy:
```bash
curl http://127.0.0.1:8080/actuator/health
# {"status":"UP"}
```

#### Step 3: Start the Member & Staff Frontend UI
```bash
cd frontend
npm install
npm run dev
```
*(The Vite dev server starts on `http://127.0.0.1:5173` with automatic API proxying to port `8080`)*

#### Step 4 (Optional): Start the Public Website
```bash
cd public-website
npm install
npm run dev
```
*(Starts on `http://localhost:3200` with `/api` proxying to port `8080`)*

---

## 🔑 Default Admin Credentials

When running with `SPRING_PROFILES_ACTIVE=local`, the system automatically bootstraps an initial administrator account using the values configured in your `.env` file (production never bootstraps a default administrator; see [docs/PRODUCTION.md](docs/PRODUCTION.md)):

- **Email**: `admin@example.invalid` (or what you configured in `.env`)
- **Password**: `change-me-admin-password` (or what you configured in `.env`)
- **Role**: `ADMIN`

To sign in:
1. Open the member & staff UI at **http://127.0.0.1:5173** (dev) or **http://127.0.0.1:3000** (Docker).
2. Click **Sign In** in the top bar (or left sidebar).
3. Enter the email and password above.
4. You now have full access to create librarian accounts, add books, register members, approve membership claims, and manage loans.

---

## 📡 REST API Reference

All protected endpoints require an HTTP header:
`Authorization: Bearer <your_jwt_token>`

### 1. Authentication, Registration & Password Recovery (`/api/auth`, `/api/membership-claims`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | **Public** | Authenticate with email & password (rate-limited); returns short-lived HS256 JWT access token and sets `HttpOnly` refresh cookie |
| `POST` | `/api/auth/refresh` | **Public** | Rotate the `HttpOnly` refresh cookie and issue a fresh access token |
| `POST` | `/api/auth/logout` | **Public** | Revoke the refresh session and clear the refresh cookie |
| `POST` | `/api/auth/register` | **Public** | Request a registration verification email (`202 Accepted`). See [registration and staff activation](docs/P0_STEP_01_REGISTRATION_SECURITY_REPORT.md) |
| `POST` | `/api/auth/resend` | **Public** | Resend a registration verification email (`202 Accepted`) |
| `POST` | `/api/auth/verify` | **Public** | Verify registration token and set full name & password |
| `POST` | `/api/auth/forgot-password` | **Public** | Request a self-service password reset email (`202 Accepted` unconditionally; IP + HMAC account rate-limited) |
| `POST` | `/api/auth/reset-password` | **Public** | Complete password reset with a single-use 30-minute token (`204 No Content`); rotates `token_version` and never re-enables disabled accounts |
| `POST` | `/api/auth/change-password` | **Authenticated** | Change password for the currently authenticated user and rotate `token_version` |
| `GET` | `/api/auth/me` | **Authenticated** | Returns current user subject email and granted roles |
| `GET` | `/api/membership-claims` | **STAFF / ADMIN** | List pending offline-member account claims awaiting staff approval |
| `POST` | `/api/membership-claims/{id}/approve` | **STAFF / ADMIN** | Approve a verified membership claim after identity verification |
| `POST` | `/api/membership-claims/{id}/reject` | **STAFF / ADMIN** | Reject a pending membership claim |

### 2. Books & Physical Copies (`/api/books`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/books` | **Public** | List books with optional `?search=` and `?category=` filters |
| `GET` | `/api/books/categories` | **Public** | List distinct catalog categories |
| `GET` | `/api/books/{id}` | **Public** | Get detailed information & copy counts for a specific book |
| `GET` | `/api/books/{id}/copies` | **STAFF / ADMIN** | List individual physical copies and barcodes for a title |
| `POST` | `/api/books/{id}/copies` | **STAFF / ADMIN** | Add a new physical copy (`CPY-xxxx-xx` or custom barcode) |
| `PATCH` | `/api/books/{id}/copies/{copyId}` | **STAFF / ADMIN** | Update copy shelf location, condition notes, or `AVAILABLE`/`DAMAGED`/`LOST` status |
| `DELETE` | `/api/books/{id}/copies/{copyId}` | **STAFF / ADMIN** | Remove an unused extra physical copy |
| `GET` | `/api/books/isbn/{isbn}` | **STAFF / ADMIN** | Look up verified metadata & cover artwork by ISBN-10 / ISBN-13 via Open Library |
| `POST` | `/api/books` | **STAFF / ADMIN** | Create a new book (supports `category`, `shelfLocation`, `initialCopies`) |
| `PUT` | `/api/books/{id}` | **STAFF / ADMIN** | Update existing book attributes |
| `DELETE` | `/api/books/{id}` | **STAFF / ADMIN** | Delete a book by ID |

### 3. Members (`/api/members`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/members` | **STAFF / ADMIN** | List all registered library members with borrowing standing & unpaid fines |
| `GET` | `/api/members/{id}` | **STAFF / ADMIN** | Get full patron profile, active/returned loans, fines, and hold history |
| `POST` | `/api/members` | **STAFF / ADMIN** | Register a new library member |
| `PUT` | `/api/members/{id}` | **STAFF / ADMIN** | Update member name, email, phone, and staff notes |
| `PATCH` | `/api/members/{id}/status` | **STAFF / ADMIN** | Activate or deactivate a member profile |
| `DELETE` | `/api/members/{id}` | **STAFF / ADMIN** | Delete a member with no loan history or active holds |

### 4. Loans & Fines (`/api/loans`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/loans/active` | **STAFF / ADMIN** | List all currently active (unreturned) loans |
| `GET` | `/api/loans/overdue` | **STAFF / ADMIN** | List all overdue loans with live fine accrual |
| `GET` | `/api/loans/fines` | **STAFF / ADMIN** | List active accruing overdue loans and settled/unpaid fine records |
| `GET` | `/api/loans/{id}` | **STAFF / ADMIN** | Get details for a specific loan |
| `POST` | `/api/loans` | **STAFF / ADMIN** | Borrow an available copy (`bookId`, `memberId`, optional `copyId`) |
| `POST` | `/api/loans/{id}/return` | **STAFF / ADMIN** | Return a loan, assess any overdue fine, and promote waiting hold if queued |
| `POST` | `/api/loans/{id}/renew` | **STAFF / ADMIN** | Renew an active loan (+14 days, max 2, blocked by holds or unpaid fines) |
| `POST` | `/api/loans/{id}/fine/pay` | **STAFF / ADMIN** | Record payment for an unpaid returned-loan fine |
| `POST` | `/api/loans/{id}/fine/waive` | **STAFF / ADMIN** | Waive an unpaid returned-loan fine |

### 5. Member Self-Service, Holds, Reading Lists, Suggestions & Notifications (`/api/me`, `/api/holds`, `/api/book-suggestions`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/me/loans` | **Authenticated** | Self-service 14-day checkout for own account (`{ "bookId": ... }`) |
| `GET` | `/api/me/bookshelf` | **Authenticated** | Get active loans, return history, unpaid fines, standing limits, holds, and card ID |
| `POST` | `/api/me/loans/{id}/renew` | **Authenticated** | Self-service 14-day renewal on own loan |
| `GET` | `/api/me/want-to-read` | **Authenticated** | List books saved to the member's Want to Read list |
| `PUT` | `/api/me/want-to-read/{bookId}` | **Authenticated** | Save a book to Want to Read |
| `DELETE` | `/api/me/want-to-read/{bookId}` | **Authenticated** | Remove a book from Want to Read |
| `POST` | `/api/me/book-suggestions` | **Authenticated** | Submit a title & author suggestion for acquisition |
| `GET` | `/api/me/book-suggestions` | **Authenticated** | List the signed-in member's book suggestions and status |
| `GET` | `/api/book-suggestions` | **STAFF / ADMIN** | List pending reader book suggestions for acquisition review |
| `DELETE` | `/api/book-suggestions/{id}` | **STAFF / ADMIN** | Dismiss a pending book suggestion and its duplicates |
| `GET` | `/api/me/notifications` | **Authenticated** | List up to 30 recent notifications and unread badge count |
| `POST` | `/api/me/notifications/{id}/read` | **Authenticated** | Mark a single notification as read |
| `POST` | `/api/me/notifications/read-all` | **Authenticated** | Mark all unread notifications as read |
| `POST` | `/api/holds` | **Authenticated** | Place a FIFO reservation hold on a loaned-out or held book |
| `POST` | `/api/holds/{id}/cancel` | **Authenticated** | Cancel own hold (or any hold for staff), promoting next in queue |
| `GET` | `/api/holds/active` | **STAFF / ADMIN** | List all ready pickups and FIFO waiting holds |
| `POST` | `/api/holds/{id}/fulfill` | **STAFF / ADMIN** | Convert a ready-for-pickup hold into an active 14-day loan |

### 6. Administration & Jobs (`/api/admin`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/users` | **ADMIN** | List all registered user accounts, roles, and enabled state |
| `POST` | `/api/admin/users` | **ADMIN** | Provision new user accounts (`LIBRARIAN` or `MEMBER`) |
| `PATCH` | `/api/admin/users/{id}/status` | **ADMIN** | Enable or disable a login account |
| `PATCH` | `/api/admin/users/{id}/role` | **ADMIN** | Reassign account role between `LIBRARIAN` and `MEMBER` |
| `POST` | `/api/admin/users/{id}/reset-password` | **ADMIN** | Reset a user account password |
| `POST` | `/api/admin/jobs/run-reminders` | **ADMIN** | Trigger hold-expiration and due-soon/overdue reminder jobs manually |

### 7. Interactive API Documentation
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/swagger-ui.html` | **Public (local/default)** | Interactive OpenAPI / Swagger UI playground (disabled in `production` profile) |
| `GET` | `/v3/api-docs` | **Public (local/default)** | Raw OpenAPI JSON specification (disabled in `production` profile) |

### 8. System Health
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/actuator/health` | **Public** | Spring Boot Actuator health status (`readiness` group includes DB in production) |

---

## 🧪 Testing & Quality Assurance

### Backend Tests
Execute unit and Testcontainers PostgreSQL integration tests (covering circulation concurrency, Flyway `V1–V14`, registration, forgot/reset password lifecycle, token revocation, and rate limits) from `backend/`:

```bash
cd backend

# Run fast unit & controller slice tests (no Docker required)
./mvnw -B test -Dtest='!*IntegrationTest,!*LifecycleTest,!*ApplicationTests'

# Run full suite including Testcontainers PostgreSQL 17 integration tests
./mvnw -B verify
```

### Member Frontend Checks
Run TypeScript static verification, Vitest suites, and production build checks:

```bash
cd frontend

# Verify TypeScript types
npm run typecheck

# Run unit & component tests with Vitest
npm test

# Build production bundle
npm run build
```

### Public Website Checks
Run linting, TypeScript checks, unit/security-header tests, and production build checks:

```bash
cd public-website

# Lint source files
npm run lint

# Verify TypeScript types
npm run typecheck

# Run unit & security-header tests with Vitest
npm test

# Build production bundle
VITE_MEMBER_APP_URL=https://members.example.test/ npm run build
```

---

## Production & Staging Deployment

- **Production (`compose.production.yaml`)**: Standalone HTTPS deployment serving both the Athenaeum public catalog and the member/staff application behind hardened TLS Nginx (HTTP → HTTPS redirect, HSTS, strict CSP, `Permissions-Policy`, `gzip`), `production` Spring profile, and operator-reviewed administrator provisioning. See the [production runbook](docs/PRODUCTION.md).
- **Isolated Staging (`compose.staging.yaml`)**: Standalone loopback verification stack using an external env file and isolated database volume. See the [staging and recovery runbook](docs/STAGING_RUNBOOK.md).
- **Readiness Audit & Roadmap**: See [docs/update.md](docs/update.md) for completed Phase 0 launch blockers and optional future enhancements.

---

## Configuration & Environment Variables

| Variable | Required | Default in `.env.example` / `application.properties` | Description |
| :--- | :---: | :--- | :--- |
| `LIBRARY_DB_PASSWORD` | **Yes** | `change-me-db-password` | PostgreSQL database password (min. 32 chars in `compose.production.yaml`) |
| `SPRING_PROFILES_ACTIVE` | No | `local` | Active Spring profile (`local` enables initial admin bootstrap) |
| `LIBRARY_JWT_SECRET_BASE64` | **Yes** | `replace-with-base64-encoded-32-byte-secret` | 256-bit Base64 secret key for HS256 JWT signature verification |
| `LIBRARY_ADMIN_EMAIL` | Local only | `admin@example.invalid` | Email address for locally bootstrapped administrator |
| `LIBRARY_ADMIN_PASSWORD` | Local only | `change-me-admin-password` | Initial password (min. 12 characters) for locally bootstrapped admin |
| `APP_MAX_ACTIVE_LOANS` | No | `5` | Maximum concurrent active loans per member |
| `APP_DAILY_FINE_RATE` | No | `0.50` | Daily overdue fine rate |
| `APP_FINE_BLOCK_THRESHOLD` | No | `10.00` | Unpaid fine threshold that blocks borrowing and renewals |
| `APP_DUE_SOON_DAYS` | No | `2` | Days before due date to send due-soon reminders |
| `LIBRARY_MEMBER_APP_URL` | No | `http://localhost:3000/` | Base URL used by registration (`#verify=`) and password reset (`#reset=`) email links |
| `LIBRARY_EMAIL_ENABLED` | No | `false` | Enables SMTP delivery for verification, password reset, and notification emails |
| `LIBRARY_EMAIL_FROM` | No | `no-reply@athenaeum.local` | Sender address for outgoing emails |
| `SPRING_MAIL_HOST` | No | `localhost` (`mailpit` in Compose) | SMTP server hostname |
| `SPRING_MAIL_PORT` | No | `1025` | SMTP server port |
| `LIBRARY_LOGIN_ACCOUNT_LIMIT` | No | `5` | Failed-login budget per normalized account email per window |
| `LIBRARY_LOGIN_IP_LIMIT` | No | `30` | Failed-login budget per client IP address per window |
| `LIBRARY_LOGIN_WINDOW_SECONDS` | No | `300` | Login rate-limit window duration in seconds |
| `LIBRARY_PASSWORD_RESET_ACCOUNT_LIMIT` | No | `5` | Password-reset request budget per normalized account email per window |
| `LIBRARY_PASSWORD_RESET_IP_LIMIT` | No | `30` | Password-reset request budget per client IP address per window |
| `LIBRARY_PASSWORD_RESET_SUBMIT_IP_LIMIT` | No | `40` | Password-reset completion attempts per client IP address per window |
| `LIBRARY_PASSWORD_RESET_WINDOW_SECONDS` | No | `900` | Password-reset rate-limit window duration in seconds |
| `PUBLIC_WEBSITE_PORT` | No | `3200` (in `compose.yaml`) | Loopback port for `public-website` in local Docker Compose |
| `VITE_MEMBER_APP_URL` | No | `http://localhost:3000/` (in `compose.yaml`) | Member app URL baked into `public-website` links at build time |
| `STAGING_HTTP_PORT` | No | `3100` | Loopback port for `compose.staging.yaml` |

For production TLS, hostname, and SMTP credentials (`MEMBER_HOST`, `PUBLIC_HOST`, `TLS_DIRECTORY`, `HTTP_PORT`, `HTTPS_PORT`, `HTTPS_BIND_ADDRESS`, `SPRING_MAIL_USERNAME`, `SPRING_MAIL_PASSWORD`), see [docs/PRODUCTION.md](docs/PRODUCTION.md).

---

## 🔄 CI/CD Pipeline

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on pull requests and pushes to `main` or `feature/**` branches:

- The backend runs `./mvnw -B verify` on Java 21 with PostgreSQL 17 Testcontainers.
- The member app and public website each run a clean `npm ci`, `npm audit --omit=dev --audit-level=high`, strict `npm run lint`, TypeScript checks, Vitest, and a production build on Node.js 24 (building `public-website` against a test HTTPS member origin).
- A required summary job verifies both frontend builds succeed.
- Docker Compose validates `compose.yaml`, `compose.staging.yaml`, and `compose.production.yaml`.
- A `Docker Image Builds` job builds the `backend`, `frontend`, and `public-website` container images on every PR.

---

## 📄 License

This project is open-source and available under the standard MIT License.
