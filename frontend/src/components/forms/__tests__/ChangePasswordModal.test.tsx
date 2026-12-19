import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/api/authApi';
import { ApiError } from '@/utils/errors';
import { ChangePasswordModal } from '../ChangePasswordModal';

const mockLogout = vi.fn();
const mockOpenSignInModal = vi.fn();
const mockNotify = vi.fn();

vi.mock('@/components/ui/ModalDialog', () => ({
  ModalDialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    logout: mockLogout,
    openSignInModal: mockOpenSignInModal,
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

describe('ChangePasswordModal', () => {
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
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('logs out, closes modal, opens sign-in modal, and notifies after password change succeeds', async () => {
    const changePasswordSpy = vi.spyOn(authApi, 'changePassword').mockResolvedValue(undefined);
    const onClose = vi.fn();

    await act(async () => {
      root.render(<ChangePasswordModal open email="reader@athenaeum.local" onClose={onClose} />);
    });

    const currentInput = container.querySelector<HTMLInputElement>('#change-current-password')!;
    const newInput = container.querySelector<HTMLInputElement>('#change-new-password')!;
    const form = container.querySelector<HTMLFormElement>('form')!;

    await act(async () => {
      setNativeInputValue(currentInput, 'OldPassword123!');
      setNativeInputValue(newInput, 'NewStrongPassword123!');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(changePasswordSpy).toHaveBeenCalledExactlyOnceWith({
      currentPassword: 'OldPassword123!',
      newPassword: 'NewStrongPassword123!',
    });
    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockOpenSignInModal).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith({
      variant: 'success',
      title: 'Password updated',
      message: 'Please sign in with your new password.',
    });
  });

  it('keeps the session active and displays the error alert when password change fails', async () => {
    vi.spyOn(authApi, 'changePassword').mockRejectedValue(
      new ApiError(400, 'Current password is incorrect'),
    );
    const onClose = vi.fn();

    await act(async () => {
      root.render(<ChangePasswordModal open email="reader@athenaeum.local" onClose={onClose} />);
    });

    const currentInput = container.querySelector<HTMLInputElement>('#change-current-password')!;
    const newInput = container.querySelector<HTMLInputElement>('#change-new-password')!;
    const form = container.querySelector<HTMLFormElement>('form')!;

    await act(async () => {
      setNativeInputValue(currentInput, 'WrongPassword123!');
      setNativeInputValue(newInput, 'NewStrongPassword123!');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mockLogout).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(mockOpenSignInModal).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Current password is incorrect',
    );
  });
});
