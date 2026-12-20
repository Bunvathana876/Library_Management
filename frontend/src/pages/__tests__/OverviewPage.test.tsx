import 'temporal-polyfill/global';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OverviewPage } from '@/pages/OverviewPage';
import type { Book, HoldResponse, LoanResponse, Member, MemberBookshelfResponse } from '@/types/api';

const authState = {
  isAuthenticated: false,
  isStaff: false,
  openRegisterModal: vi.fn(),
};

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: authState.isAuthenticated
      ? { email: authState.isStaff ? 'staff@library.local' : 'reader@library.local', roles: authState.isStaff ? (['LIBRARIAN'] as const) : (['MEMBER'] as const) }
      : null,
    isAuthenticated: authState.isAuthenticated,
    isRestoring: false,
    sessionUnavailable: false,
    retrySession: vi.fn(),
    isStaff: authState.isStaff,
    isAdmin: false,
    isMember: authState.isAuthenticated && !authState.isStaff,
    signInModalOpen: false,
    signInMode: 'login' as const,
    openSignInModal: vi.fn(),
    openRegisterModal: authState.openRegisterModal,
    closeSignInModal: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

const sampleBooks: Book[] = [
  {
    id: 1,
    title: 'Clean Code',
    author: 'Robert C. Martin',
    publicationYear: 2008,
    available: true,
    totalCopies: 3,
    availableCopies: 2,
    loanedCopies: 1,
    onHoldCopies: 0,
  },
  {
    id: 2,
    title: 'DDIA',
    author: 'Martin Kleppmann',
    publicationYear: 2017,
    available: false,
    reservedForPickup: true,
    totalCopies: 2,
    availableCopies: 0,
    loanedCopies: 1,
    onHoldCopies: 1,
  },
];

describe('OverviewPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    authState.isAuthenticated = false;
    authState.isStaff = false;
    authState.openRegisterModal.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders guest discovery view with registration CTA, catalog inspection, and retry banner', async () => {
    const onNavigate = vi.fn();
    const onInspectBook = vi.fn();
    const onRetryBooks = vi.fn();

    await act(async () => {
      root.render(
        <OverviewPage
          books={sampleBooks}
          activeLoans={[]}
          overdueLoans={[]}
          members={[]}
          loadingBooks={false}
          booksError="Catalog timed out"
          onRetryBooks={onRetryBooks}
          onNavigate={onNavigate}
          onInspectBook={onInspectBook}
          onOpenAddBook={vi.fn()}
          onOpenBorrowBook={vi.fn()}
          onOpenRegisterMember={vi.fn()}
          onRequestReturnLoan={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('A place for your next chapter.');
    expect(container.textContent).toContain('Catalog timed out');

    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry catalog',
    )!;
    await act(async () => {
      retryBtn.click();
    });
    expect(onRetryBooks).toHaveBeenCalledTimes(1);

    const createAccountBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Create Account',
    )!;
    await act(async () => {
      createAccountBtn.click();
    });
    expect(authState.openRegisterModal).toHaveBeenCalledTimes(1);

    const browseBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Browse Catalog'),
    )!;
    await act(async () => {
      browseBtn.click();
    });
    expect(onNavigate).toHaveBeenCalledWith('books');

    const detailsBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Details: Clean Code"]',
    )!;
    await act(async () => {
      detailsBtn.click();
    });
    expect(onInspectBook).toHaveBeenCalledWith(1);
  });

  it('renders authenticated member borrowing summary and navigates to My Bookshelf', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = false;
    const onNavigate = vi.fn();

    const bookshelf: MemberBookshelfResponse = {
      memberId: 7,
      fullName: 'Alice Reader',
      email: 'alice@library.local',
      activeLoans: [
        {
          id: 10,
          bookId: 1,
          bookTitle: 'Clean Code',
          memberId: 7,
          memberName: 'Alice Reader',
          borrowedOn: '2026-12-01',
          dueOn: '2026-12-15',
          returnedOn: null,
          overdue: false,
          renewalCount: 0,
          maxRenewals: 2,
          lastRenewedOn: null,
          hasActiveHold: false,
          renewable: true,
          renewDisabledReason: null,
          heldForMemberName: null,
        },
      ],
      returnHistory: [],
      activeHolds: [
        {
          id: 20,
          bookId: 2,
          bookTitle: 'DDIA',
          bookAuthor: 'Martin Kleppmann',
          bookIsbn: null,
          bookCoverUrl: null,
          memberId: 7,
          memberName: 'Alice Reader',
          memberEmail: 'alice@library.local',
          status: 'WAITING',
          queuePosition: 1,
          placedAt: '2026-12-02T00:00:00Z',
          readyAt: null,
          expiresOn: null,
        },
      ],
      pastHolds: [],
    };

    await act(async () => {
      root.render(
        <OverviewPage
          books={sampleBooks}
          activeLoans={[]}
          overdueLoans={[]}
          members={[]}
          bookshelf={bookshelf}
          loadingBooks={false}
          onNavigate={onNavigate}
          onInspectBook={vi.fn()}
          onOpenAddBook={vi.fn()}
          onOpenBorrowBook={vi.fn()}
          onOpenRegisterMember={vi.fn()}
          onRequestReturnLoan={vi.fn()}
        />,
      );
    });

    const summary = container.querySelector('[aria-label="Your borrowing summary"]');
    expect(summary?.textContent).toContain('Alice Reader');
    expect(summary?.textContent).toContain('1 books on loan · 1 reservations');

    const shelfBtn = Array.from(summary!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('My Bookshelf'),
    )!;
    await act(async () => {
      shelfBtn.click();
    });
    expect(onNavigate).toHaveBeenCalledWith('bookshelf');
  });

  it('renders staff operational metrics, earliest-due priority queue, and desk actions', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = true;

    const laterLoan: LoanResponse = {
      id: 101,
      bookId: 1,
      copyBarcode: 'CPY-0001-01',
      bookTitle: 'Clean Code',
      memberId: 1,
      memberName: 'Alice',
      borrowedOn: '2026-12-10',
      dueOn: '2026-12-24',
      returnedOn: null,
      overdue: false,
      renewalCount: 0,
      maxRenewals: 2,
      lastRenewedOn: null,
      hasActiveHold: false,
      renewable: true,
      renewDisabledReason: null,
      heldForMemberName: null,
    };
    const earlierOverdueLoan: LoanResponse = {
      id: 102,
      bookId: 2,
      copyBarcode: 'CPY-0002-01',
      bookTitle: 'DDIA',
      memberId: 2,
      memberName: 'Bob',
      borrowedOn: '2026-11-20',
      dueOn: '2026-12-04',
      returnedOn: null,
      overdue: true,
      renewalCount: 0,
      maxRenewals: 2,
      lastRenewedOn: null,
      hasActiveHold: true,
      renewable: false,
      renewDisabledReason: 'Overdue loans cannot be renewed',
      heldForMemberName: null,
    };
    const members: Member[] = [
      { id: 1, fullName: 'Alice', email: 'alice@test', active: true, unpaidFinesTotal: 2.5 },
      { id: 2, fullName: 'Bob', email: 'bob@test', active: true, unpaidFinesTotal: 10.0 },
      { id: 3, fullName: 'Inactive', email: 'off@test', active: false, unpaidFinesTotal: 0 },
    ];
    const holds: HoldResponse[] = [
      {
        id: 1,
        bookId: 2,
        bookTitle: 'DDIA',
        bookAuthor: 'Martin Kleppmann',
        bookIsbn: null,
        bookCoverUrl: null,
        memberId: 1,
        memberName: 'Alice',
        memberEmail: 'alice@test',
        status: 'READY_FOR_PICKUP',
        queuePosition: 0,
        placedAt: '2026-12-01T00:00:00Z',
        readyAt: '2026-12-05T00:00:00Z',
        expiresOn: '2026-12-08',
      },
      {
        id: 2,
        bookId: 2,
        bookTitle: 'DDIA',
        bookAuthor: 'Martin Kleppmann',
        bookIsbn: null,
        bookCoverUrl: null,
        memberId: 2,
        memberName: 'Bob',
        memberEmail: 'bob@test',
        status: 'WAITING',
        queuePosition: 1,
        placedAt: '2026-12-02T00:00:00Z',
        readyAt: null,
        expiresOn: null,
      },
    ];

    const onOpenBorrowBook = vi.fn();
    const onOpenScanner = vi.fn();
    const onOpenAddBook = vi.fn();
    const onOpenRegisterMember = vi.fn();
    const onRequestReturnLoan = vi.fn();

    await act(async () => {
      root.render(
        <OverviewPage
          books={sampleBooks}
          activeLoans={[laterLoan, earlierOverdueLoan]}
          overdueLoans={[earlierOverdueLoan]}
          members={members}
          activeHolds={holds}
          loadingBooks={false}
          loadingStaff={false}
          onNavigate={vi.fn()}
          onInspectBook={vi.fn()}
          onOpenAddBook={onOpenAddBook}
          onOpenBorrowBook={onOpenBorrowBook}
          onOpenScanner={onOpenScanner}
          onOpenRegisterMember={onOpenRegisterMember}
          onRequestReturnLoan={onRequestReturnLoan}
        />,
      );
    });

    const metrics = container.querySelector('[aria-label="Library metrics"]');
    expect(metrics?.textContent).toContain('2');
    expect(metrics?.textContent).toContain('of 5 physical copies');
    expect(metrics?.textContent).toContain('2 total reservations');

    expect(container.textContent).toContain('$12.50');
    expect(container.textContent).toContain('Active members2');

    // Earliest due loan appears first in Returns to follow up
    const queueTitles = Array.from(container.querySelectorAll('.operational-queue .queue-row-title')).map(
      (el) => el.textContent,
    );
    expect(queueTitles).toEqual(['DDIA', 'Clean Code']);

    const returnDdiaBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Return Book: DDIA"]',
    )!;
    await act(async () => {
      returnDdiaBtn.click();
    });
    expect(onRequestReturnLoan).toHaveBeenCalledWith(earlierOverdueLoan);

    // Desk CTA callbacks
    const clickByText = async (label: string) => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      )!;
      await act(async () => {
        btn.click();
      });
    };

    await clickByText('Scan a code');
    await clickByText('Issue Loan');
    await clickByText('Add book');
    await clickByText('Register member');

    expect(onOpenScanner).toHaveBeenCalledTimes(1);
    expect(onOpenBorrowBook).toHaveBeenCalledTimes(1);
    expect(onOpenAddBook).toHaveBeenCalledTimes(1);
    expect(onOpenRegisterMember).toHaveBeenCalledTimes(1);
  });
});
