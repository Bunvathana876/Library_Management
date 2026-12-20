import 'temporal-polyfill/global';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loansApi } from '@/api/loansApi';
import { LoansPage } from '@/pages/LoansPage';
import type { HoldResponse, LoanResponse } from '@/types/api';
import { ApiError } from '@/utils/errors';

const authState = {
  isAuthenticated: false,
  isStaff: false,
  openSignInModal: vi.fn(),
};

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: authState.isAuthenticated
      ? {
          email: authState.isStaff ? 'staff@library.local' : 'member@library.local',
          roles: authState.isStaff ? (['LIBRARIAN'] as const) : (['MEMBER'] as const),
        }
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
    openSignInModal: authState.openSignInModal,
    openRegisterModal: vi.fn(),
    closeSignInModal: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const activeLoan: LoanResponse = {
  id: 10,
  bookId: 1,
  copyBarcode: 'CPY-0001-01',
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
};

const overdueLoan: LoanResponse = {
  id: 11,
  bookId: 2,
  copyBarcode: 'CPY-0002-01',
  bookTitle: 'DDIA',
  memberId: 8,
  memberName: 'Bob Overdue',
  borrowedOn: '2026-11-10',
  dueOn: '2026-11-24',
  returnedOn: null,
  overdue: true,
  overdueDays: 10,
  fineAmount: 5.0,
  fineStatus: 'UNPAID',
  renewalCount: 0,
  maxRenewals: 2,
  lastRenewedOn: null,
  hasActiveHold: false,
  renewable: false,
  renewDisabledReason: 'Overdue loans cannot be renewed',
  heldForMemberName: null,
};

const returnedUnpaidFineLoan: LoanResponse = {
  id: 12,
  bookId: 3,
  copyBarcode: 'CPY-0003-01',
  bookTitle: 'Refactoring',
  memberId: 9,
  memberName: 'Carol Fine',
  borrowedOn: '2026-11-01',
  dueOn: '2026-11-15',
  returnedOn: '2026-11-25',
  overdue: false,
  overdueDays: 10,
  fineAmount: 5.0,
  fineStatus: 'UNPAID',
  renewalCount: 0,
  maxRenewals: 2,
  lastRenewedOn: null,
  hasActiveHold: false,
  renewable: false,
  renewDisabledReason: 'Already returned',
  heldForMemberName: null,
};

const readyHold: HoldResponse = {
  id: 21,
  bookId: 4,
  bookTitle: 'Effective Java',
  bookAuthor: 'Joshua Bloch',
  bookIsbn: null,
  bookCoverUrl: null,
  copyBarcode: 'CPY-0004-01',
  memberId: 7,
  memberName: 'Alice Reader',
  memberEmail: 'alice@library.local',
  status: 'READY_FOR_PICKUP',
  queuePosition: 0,
  placedAt: '2026-12-01T00:00:00Z',
  readyAt: '2026-12-05T00:00:00Z',
  expiresOn: '2026-12-08',
};

const waitingHold: HoldResponse = {
  id: 22,
  bookId: 5,
  bookTitle: 'Domain-Driven Design',
  bookAuthor: 'Eric Evans',
  bookIsbn: null,
  bookCoverUrl: null,
  memberId: 8,
  memberName: 'Bob Overdue',
  memberEmail: 'bob@library.local',
  status: 'WAITING',
  queuePosition: 1,
  placedAt: '2026-12-02T00:00:00Z',
  readyAt: null,
  expiresOn: null,
};

describe('LoansPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    authState.isAuthenticated = false;
    authState.isStaff = false;
    authState.openSignInModal.mockClear();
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

  it('restricts non-staff access and prompts guests to sign in', async () => {
    await act(async () => {
      root.render(
        <LoansPage
          activeLoans={[]}
          overdueLoans={[]}
          fineLoans={[]}
          activeHolds={[]}
          loading={false}
          onBorrowBook={vi.fn()}
          onOpenScanner={vi.fn()}
          onRequestReturnLoan={vi.fn()}
          onRenewLoan={vi.fn()}
          onPayFine={vi.fn()}
          onWaiveFine={vi.fn()}
          onFulfillHold={vi.fn()}
          onCancelHold={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Sign in for Loans & Returns');
    const signInBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sign In'),
    )!;
    await act(async () => {
      signInBtn.click();
    });
    expect(authState.openSignInModal).toHaveBeenCalledTimes(1);

    authState.isAuthenticated = true;
    await act(async () => {
      root.render(
        <LoansPage
          activeLoans={[]}
          overdueLoans={[]}
          fineLoans={[]}
          activeHolds={[]}
          loading={false}
          onBorrowBook={vi.fn()}
          onOpenScanner={vi.fn()}
          onRequestReturnLoan={vi.fn()}
          onRenewLoan={vi.fn()}
          onPayFine={vi.fn()}
          onWaiveFine={vi.fn()}
          onFulfillHold={vi.fn()}
          onCancelHold={vi.fn()}
        />,
      );
    });
    expect(container.textContent).toContain('Staff permissions required');
  });

  it('supports tabs, filtering, and desk actions across loans, overdue, holds, and fines', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = true;

    const onOpenScanner = vi.fn();
    const onRequestReturnLoan = vi.fn();
    const onRenewLoan = vi.fn().mockResolvedValue(undefined);
    const onPayFine = vi.fn().mockResolvedValue(undefined);
    const onWaiveFine = vi.fn().mockResolvedValue(undefined);
    const onFulfillHold = vi.fn().mockResolvedValue(undefined);
    const onCancelHold = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <LoansPage
          activeLoans={[activeLoan, overdueLoan]}
          overdueLoans={[overdueLoan]}
          fineLoans={[overdueLoan, returnedUnpaidFineLoan]}
          activeHolds={[readyHold, waitingHold]}
          loading={false}
          onBorrowBook={vi.fn()}
          onOpenScanner={onOpenScanner}
          onRequestReturnLoan={onRequestReturnLoan}
          onRenewLoan={onRenewLoan}
          onPayFine={onPayFine}
          onWaiveFine={onWaiveFine}
          onFulfillHold={onFulfillHold}
          onCancelHold={onCancelHold}
        />,
      );
    });

    // Active Loans tab actions
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Renew Loan #10: Clean Code"]')!.click();
      container.querySelector<HTMLButtonElement>('button[aria-label="Return Book: Clean Code (Loan #10)"]')!.click();
    });
    expect(onRenewLoan).toHaveBeenCalledWith(activeLoan);
    expect(onRequestReturnLoan).toHaveBeenCalledWith(activeLoan);

    // Scan Return button
    const scanBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Scan Return'),
    )!;
    await act(async () => {
      scanBtn.click();
    });
    expect(onOpenScanner).toHaveBeenCalledWith('return');

    // Search filter narrows active rows and clear filter restores them
    const filterInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Filter loans, fines, or holds by book, member, or ID"]',
    )!;
    await act(async () => {
      setNativeInputValue(filterInput, 'LOAN-0011');
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('DDIA');

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Clear loan filter"]')!.click();
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);

    // Switch to Overdue tab
    const tabByLabel = (label: string) =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((t) =>
        t.textContent?.includes(label),
      )!;

    await act(async () => {
      tabByLabel('Overdue').click();
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('DDIA');

    // Switch to Holds Queue tab -> fulfill ready hold & cancel waiting hold
    await act(async () => {
      tabByLabel('Holds Queue').click();
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);

    const checkoutBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Checkout to Holder',
    )!;
    await act(async () => {
      checkoutBtn.click();
    });
    expect(onFulfillHold).toHaveBeenCalledWith(readyHold);

    const cancelButtons = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Cancel',
    );
    await act(async () => {
      cancelButtons[1].click();
    });
    expect(onCancelHold).toHaveBeenCalledWith(waitingHold);

    // Switch to Fines Desk tab -> Return First (accruing), Mark Paid, Waive
    await act(async () => {
      tabByLabel('Fines Desk').click();
    });
    const returnFirstBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Return First',
    )!;
    const payBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Mark Paid',
    )!;
    const waiveBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Waive',
    )!;

    await act(async () => {
      returnFirstBtn.click();
      payBtn.click();
      waiveBtn.click();
    });
    expect(onRequestReturnLoan).toHaveBeenCalledWith(overdueLoan);
    expect(onPayFine).toHaveBeenCalledWith(returnedUnpaidFineLoan);
    expect(onWaiveFine).toHaveBeenCalledWith(returnedUnpaidFineLoan);
  });

  it('validates loan ID lookup input, displays receipt card on hit, and handles errors', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = true;
    const onBorrowBook = vi.fn();

    const getLoanSpy = vi
      .spyOn(loansApi, 'getLoanById')
      .mockResolvedValueOnce(activeLoan)
      .mockRejectedValueOnce(new ApiError(404, 'Loan with ID 999 not found'));

    await act(async () => {
      root.render(
        <LoansPage
          activeLoans={[]}
          overdueLoans={[]}
          fineLoans={[]}
          activeHolds={[]}
          loading={false}
          onBorrowBook={onBorrowBook}
          onOpenScanner={vi.fn()}
          onRequestReturnLoan={vi.fn()}
          onRenewLoan={vi.fn()}
          onPayFine={vi.fn()}
          onWaiveFine={vi.fn()}
          onFulfillHold={vi.fn()}
          onCancelHold={vi.fn()}
        />,
      );
    });

    // Empty active loans Borrow Book CTA
    const borrowBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Borrow Book',
    )!;
    await act(async () => {
      borrowBtn.click();
    });
    expect(onBorrowBook).toHaveBeenCalledTimes(1);

    const lookupInput = container.querySelector<HTMLInputElement>('input[aria-label="Loan ID number"]')!;
    const lookupForm = lookupInput.closest('form')!;

    // Invalid (<= 0) loan ID shows inline error without calling API
    await act(async () => {
      setNativeInputValue(lookupInput, '0');
    });
    await act(async () => {
      lookupForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(getLoanSpy).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Enter a positive loan ID number.',
    );

    // Valid ID displays receipt and Dismiss hides it
    await act(async () => {
      setNativeInputValue(lookupInput, '10');
    });
    await act(async () => {
      lookupForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(getLoanSpy).toHaveBeenCalledWith(10);
    const receipt = container.querySelector('.receipt-card');
    expect(receipt?.textContent).toContain('LOAN-0010');
    expect(receipt?.textContent).toContain('CPY-0001-01');
    expect(receipt?.textContent).toContain('Alice Reader');

    const dismissBtn = Array.from(receipt!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Dismiss',
    )!;
    await act(async () => {
      dismissBtn.click();
    });
    expect(container.querySelector('.receipt-card')).toBeNull();

    // Missing ID surfaces server 404 message
    await act(async () => {
      setNativeInputValue(lookupInput, '999');
    });
    await act(async () => {
      lookupForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Loan with ID 999 not found');
  });
});
