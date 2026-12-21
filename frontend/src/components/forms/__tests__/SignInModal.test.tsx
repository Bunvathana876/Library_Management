import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/api/authApi';
import { ApiError } from '@/utils/errors';
import { SignInModal } from '../SignInModal';

const mockLogin = vi.fn();
const mockNotify = vi.fn();

vi.mock('@/components/ui/ModalDialog', () => ({
  ModalDialog: ({
    open,
    title,
    children,
  }: {
    open: boolean;
    title: string;
    children: ReactNode;
  }) =>
    open ? (
      <div data-testid="modal">
        <h2>{title}</h2>
        {children}
      </div>
    ) : null,
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
  }),
}));

vi.mock('@/context/ToastContext', () => ({
  useToast: () => ({
    notify: mockNotify,
  }),
}));

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SignInModal forgot-password flow', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('switches from login to forgot mode, preserves entered email, requests a reset link, and returns to login', async () => {
    const forgotSpy = vi.spyOn(authApi, 'forgotPassword').mockResolvedValue(undefined);

    await act(async () => {
      root.render(<SignInModal open onClose={vi.fn()} />);
    });

    const emailInput = container.querySelector<HTMLInputElement>('#signin-email')!;
    await act(async () => {
      setNativeInputValue(emailInput, '  reader@example.test  ');
    });

    const forgotBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Forgot password?'),
    )!;
    await act(async () => forgotBtn.click());

    expect(container.querySelector('h2')?.textContent).toBe('Reset your password');
    expect(container.querySelector('#signin-password')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('#signin-email')?.value).toBe(
      'reader@example.test',
    );

    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(forgotSpy).toHaveBeenCalledExactlyOnceWith('reader@example.test');
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      'If an active account matches that email',
    );

    const backBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Back to sign in'),
    )!;
    await act(async () => backBtn.click());

    expect(container.querySelector('h2')?.textContent).toBe('Sign in to Athenaeum');
    expect(container.querySelector('#signin-password')).not.toBeNull();
  });

  it('opens directly in forgot mode and displays rate-limit errors clearly', async () => {
    vi.spyOn(authApi, 'forgotPassword').mockRejectedValue(new ApiError(429, 'Try again later'));

    await act(async () => {
      root.render(<SignInModal open initialMode="forgot" onClose={vi.fn()} />);
    });

    expect(container.querySelector('h2')?.textContent).toBe('Reset your password');
    const emailInput = container.querySelector<HTMLInputElement>('#signin-email')!;
    await act(async () => {
      setNativeInputValue(emailInput, 'reader@example.test');
    });
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Try again later');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
