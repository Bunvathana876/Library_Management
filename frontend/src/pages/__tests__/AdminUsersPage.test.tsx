import 'temporal-polyfill/global';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApi } from '@/api/adminApi';
import { ToastProvider } from '@/context/ToastContext';
import { AdminUsersPage } from '@/pages/AdminUsersPage';
import type { AccountResponse, ScheduledJobRunResponse, UserRole } from '@/types/api';
import { ApiError } from '@/utils/errors';

const authState: {
  email: string;
  roles: UserRole[];
  isAuthenticated: boolean;
  isAdmin: boolean;
  openSignInModal: ReturnType<typeof vi.fn>;
} = {
  email: 'admin@library.local',
  roles: ['ADMIN'],
  isAuthenticated: true,
  isAdmin: true,
  openSignInModal: vi.fn(),
};

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: authState.isAuthenticated
      ? {
          email: authState.email,
          roles: authState.roles,
        }
      : null,
    isAuthenticated: authState.isAuthenticated,
    isRestoring: false,
    sessionUnavailable: false,
    retrySession: vi.fn(),
    isStaff: authState.roles.includes('ADMIN') || authState.roles.includes('LIBRARIAN'),
    isAdmin: authState.isAdmin,
    isMember: authState.roles.includes('MEMBER'),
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

function setNativeSelectValue(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeAccount(overrides: Partial<AccountResponse> & Pick<AccountResponse, 'id' | 'email' | 'role'>): AccountResponse {
  return {
    enabled: true,
    ...overrides,
  };
}

const sampleAccounts: AccountResponse[] = [
  makeAccount({ id: 1, email: 'admin@library.local', role: 'ADMIN' }),
  makeAccount({ id: 2, email: 'staff@library.local', role: 'LIBRARIAN' }),
  makeAccount({ id: 3, email: 'reader@library.local', role: 'MEMBER' }),
];

function findButton(container: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
    (btn) => btn.textContent?.trim() === text,
  );
}

describe('AdminUsersPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  beforeEach(() => {
    authState.email = 'admin@library.local';
    authState.roles = ['ADMIN'];
    authState.isAuthenticated = true;
    authState.isAdmin = true;
    authState.openSignInModal.mockReset();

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

  it('guards non-admin and guest access without fetching admin accounts', async () => {
    authState.isAuthenticated = false;
    authState.isAdmin = false;
    authState.roles = [];
    const listSpy = vi.spyOn(adminApi, 'listAccounts').mockResolvedValue([]);

    await act(async () => {
      root.render(
        <ToastProvider>
          <AdminUsersPage />
        </ToastProvider>,
      );
    });

    expect(listSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Admin sign-in required');

    const signInBtn = findButton(container, 'Sign In')!;
    await act(async () => {
      signInBtn.click();
    });
    expect(authState.openSignInModal).toHaveBeenCalledTimes(1);

    authState.isAuthenticated = true;
    authState.isAdmin = false;
    authState.email = 'staff@library.local';
    authState.roles = ['LIBRARIAN'];

    await act(async () => {
      root.render(
        <ToastProvider>
          <AdminUsersPage />
        </ToastProvider>,
      );
    });

    expect(listSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Administrator role required');
  });

  it('renders accounts, enforces self-disable protection, confirms role and status changes, and resets password', async () => {
    vi.spyOn(adminApi, 'listAccounts').mockResolvedValue(sampleAccounts);
    const roleSpy = vi.spyOn(adminApi, 'updateAccountRole').mockResolvedValue({
      ...sampleAccounts[2],
      role: 'LIBRARIAN',
    });
    const statusSpy = vi.spyOn(adminApi, 'updateAccountStatus').mockResolvedValue({
      ...sampleAccounts[1],
      enabled: false,
    });
    const resetSpy = vi.spyOn(adminApi, 'resetPassword').mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <ToastProvider>
          <AdminUsersPage />
        </ToastProvider>,
      );
    });

    expect(container.textContent).toContain('admin@library.local');
    expect(container.textContent).toContain('Administrator');
    expect(container.querySelector('select[aria-label="Role for admin@library.local"]')).toBeNull();

    const rows = Array.from(container.querySelectorAll('tbody tr'));
    const adminDisableBtn = findButton(rows[0], 'Disable')!;
    expect(adminDisableBtn.disabled).toBe(true);

    const roleSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Role for reader@library.local"]',
    )!;
    await act(async () => {
      setNativeSelectValue(roleSelect, 'LIBRARIAN');
    });

    const confirmRoleBtn = findButton(container, 'Change role')!;
    await act(async () => {
      confirmRoleBtn.click();
    });
    expect(roleSpy).toHaveBeenCalledExactlyOnceWith(3, 'LIBRARIAN');

    const staffDisableBtn = findButton(rows[1], 'Disable')!;
    await act(async () => {
      staffDisableBtn.click();
    });

    const confirmDisableBtn = findButton(container, 'Disable account')!;
    await act(async () => {
      confirmDisableBtn.click();
    });
    expect(statusSpy).toHaveBeenCalledExactlyOnceWith(2, false);
    expect(findButton(rows[1], 'Enable')).toBeTruthy();

    const resetBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset password for staff@library.local"]',
    )!;
    await act(async () => {
      resetBtn.click();
    });

    expect(container.textContent).toContain('Reset Account Password');
    const resetInput = container.querySelector<HTMLInputElement>('#admin-reset-pw-input')!;
    const setPasswordBtn = findButton(container, 'Set New Password')!;
    expect(setPasswordBtn.disabled).toBe(true);

    await act(async () => {
      setNativeInputValue(resetInput, 'StrongResetPassword123!');
    });
    expect(setPasswordBtn.disabled).toBe(false);

    const resetForm = resetInput.closest('form')!;
    await act(async () => {
      resetForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(resetSpy).toHaveBeenCalledExactlyOnceWith(2, 'StrongResetPassword123!');
  });

  it('creates accounts, surfaces validation/server errors, and triggers scheduled reminder jobs', async () => {
    vi.spyOn(adminApi, 'listAccounts').mockResolvedValue(sampleAccounts);
    const createdLibrarian = makeAccount({
      id: 4,
      email: 'newstaff@library.local',
      role: 'LIBRARIAN',
    });
    const createSpy = vi
      .spyOn(adminApi, 'createAccount')
      .mockResolvedValueOnce(createdLibrarian)
      .mockRejectedValueOnce(new ApiError(409, 'Email already registered'));

    const jobResult: ScheduledJobRunResponse = {
      expiredHolds: 2,
      dueSoonNotifications: 3,
      overdueNotifications: 1,
    };
    const jobsSpy = vi.spyOn(adminApi, 'runReminderJobs').mockResolvedValue(jobResult);

    await act(async () => {
      root.render(
        <ToastProvider>
          <AdminUsersPage />
        </ToastProvider>,
      );
    });

    const emailInput = container.querySelector<HTMLInputElement>('#admin-user-email')!;
    const passwordInput = container.querySelector<HTMLInputElement>('#admin-user-password')!;
    const roleSelect = container.querySelector<HTMLSelectElement>('#new-account-role')!;
    expect(container.querySelector('#admin-user-fullname')).toBeNull();

    await act(async () => {
      setNativeInputValue(emailInput, 'newstaff@library.local');
      setNativeInputValue(passwordInput, 'StaffPassword123!');
    });

    const createForm = emailInput.closest('form')!;
    await act(async () => {
      createForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(createSpy).toHaveBeenCalledWith({
      email: 'newstaff@library.local',
      password: 'StaffPassword123!',
      role: 'LIBRARIAN',
    });
    expect(container.textContent).toContain('newstaff@library.local');

    await act(async () => {
      setNativeSelectValue(roleSelect, 'MEMBER');
    });
    const fullNameInput = container.querySelector<HTMLInputElement>('#admin-user-fullname');
    expect(fullNameInput).not.toBeNull();

    await act(async () => {
      setNativeInputValue(emailInput, 'reader@library.local');
      setNativeInputValue(passwordInput, 'MemberPassword123!');
      setNativeInputValue(fullNameInput!, 'Duplicate Reader');
    });

    await act(async () => {
      createForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(createSpy).toHaveBeenCalledWith({
      email: 'reader@library.local',
      password: 'MemberPassword123!',
      role: 'MEMBER',
      fullName: 'Duplicate Reader',
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Email already registered');

    const runJobsBtn = findButton(container, 'Run Jobs Now')!;
    await act(async () => {
      runJobsBtn.click();
    });
    const confirmRunBtn = findButton(container, 'Run jobs')!;
    await act(async () => {
      confirmRunBtn.click();
    });

    expect(jobsSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      'Last manual run: 2 expired holds · 3 due-soon alerts · 1 overdue reminders.',
    );
  });
});
