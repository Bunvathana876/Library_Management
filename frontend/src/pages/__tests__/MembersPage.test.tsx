import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MembersPage } from '@/pages/MembersPage';
import type { LoanResponse, Member } from '@/types/api';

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

vi.mock('@/components/forms/MembershipClaims', () => ({
  MembershipClaims: () => <div data-testid="membership-claims" />,
}));

vi.mock('@/components/ui/QrCodeCanvas', () => ({
  QrCodeCanvas: ({ value, label }: { value: string; label: string }) => (
    <div data-testid="qr-canvas" data-value={value} aria-label={label} />
  ),
}));

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const sampleMembers: Member[] = [
  { id: 1, fullName: 'Alice Good', email: 'alice@test', active: true, activeLoanCount: 0, overdueLoanCount: 0 },
  {
    id: 2,
    fullName: 'Bob Borrowing',
    email: 'bob@test',
    phone: '+855-12-999',
    active: true,
    activeLoanCount: 2,
    overdueLoanCount: 0,
  },
  { id: 3, fullName: 'Carol Overdue', email: 'carol@test', active: true, activeLoanCount: 1, overdueLoanCount: 1 },
  {
    id: 4,
    fullName: 'Dan Blocked',
    email: 'dan@test',
    active: true,
    unpaidFinesTotal: 12.0,
    borrowingBlocked: true,
    borrowingBlockReason: 'Unpaid fines ($12.00)',
  },
  { id: 5, fullName: 'Eve Inactive', email: 'eve@test', active: false },
];

const fallbackLoan: LoanResponse[] = [];

describe('MembersPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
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
        <MembersPage
          members={sampleMembers}
          activeLoans={fallbackLoan}
          loading={false}
          onRegisterMember={vi.fn()}
          onEditMember={vi.fn()}
          onInspectMember={vi.fn()}
          onBorrowForMember={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('Sign in to view Members');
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
        <MembersPage
          members={sampleMembers}
          activeLoans={fallbackLoan}
          loading={false}
          onRegisterMember={vi.fn()}
          onEditMember={vi.fn()}
          onInspectMember={vi.fn()}
          onBorrowForMember={vi.fn()}
        />,
      );
    });
    expect(container.textContent).toContain('Staff permissions required');
  });

  it('displays standing badges, filters by search and status, triggers callbacks, and opens QR pass modal', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = true;
    const onInspectMember = vi.fn();
    const onEditMember = vi.fn();
    const onBorrowForMember = vi.fn();

    await act(async () => {
      root.render(
        <MembersPage
          members={sampleMembers}
          activeLoans={fallbackLoan}
          loading={false}
          onRegisterMember={vi.fn()}
          onEditMember={onEditMember}
          onInspectMember={onInspectMember}
          onBorrowForMember={onBorrowForMember}
        />,
      );
    });

    expect(container.querySelector('[data-testid="membership-claims"]')).not.toBeNull();
    expect(container.textContent).toContain('5 registered · 4 active accounts');
    expect(container.textContent).toContain('Good Standing');
    expect(container.textContent).toContain('Borrowing');
    expect(container.textContent).toContain('1 Overdue');
    expect(container.textContent).toContain('Blocked');
    expect(container.textContent).toContain('Inactive');
    expect(container.textContent).toContain('$12.00 unpaid');

    // Disabled Borrow buttons for blocked & inactive members
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Borrow Book for Dan Blocked"]')?.disabled,
    ).toBe(true);
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Borrow Book for Eve Inactive"]')?.disabled,
    ).toBe(true);
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Borrow Book for Alice Good"]')?.disabled,
    ).toBe(false);

    // Search by MEM card code
    const searchInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search members by name, email, phone, or card ID"]',
    )!;
    await act(async () => {
      setNativeInputValue(searchInput, 'MEM-0002');
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('Bob Borrowing');

    const clearFiltersBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Clear Filters',
    )!;
    await act(async () => {
      clearFiltersBtn.click();
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(5);

    // Status filter: blocked -> shows Dan Blocked
    const statusSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Filter members by status"]',
    )!;
    await act(async () => {
      statusSelect.value = 'blocked';
      statusSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('Dan Blocked');

    // Reset filter and test row actions + QR modal
    await act(async () => {
      statusSelect.value = 'all';
      statusSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="View history for Alice Good"]')!.click();
      container.querySelector<HTMLButtonElement>('button[aria-label="Edit Alice Good"]')!.click();
      container.querySelector<HTMLButtonElement>('button[aria-label="Borrow Book for Alice Good"]')!.click();
    });
    expect(onInspectMember).toHaveBeenCalledWith(sampleMembers[0]);
    expect(onEditMember).toHaveBeenCalledWith(sampleMembers[0]);
    expect(onBorrowForMember).toHaveBeenCalledWith(sampleMembers[0]);

    // Open & close Member QR Pass modal
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Show QR pass for Alice Good"]')!.click();
    });
    const qrCanvas = container.querySelector('[data-testid="qr-canvas"]');
    expect(qrCanvas?.getAttribute('data-value')).toBe('MEM-0001');

    const closeBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('dialog[open] button'),
    ).find((b) => b.textContent?.trim() === 'Close')!;
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('dialog[open]')).toBeNull();
  });

  it('offers Register Member action when directory is empty', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = true;
    const onRegisterMember = vi.fn();

    await act(async () => {
      root.render(
        <MembersPage
          members={[]}
          activeLoans={[]}
          loading={false}
          onRegisterMember={onRegisterMember}
          onEditMember={vi.fn()}
          onInspectMember={vi.fn()}
          onBorrowForMember={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('No members registered yet');
    const registerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Register Member'),
    )!;
    await act(async () => {
      registerBtn.click();
    });
    expect(onRegisterMember).toHaveBeenCalledTimes(1);
  });
});
