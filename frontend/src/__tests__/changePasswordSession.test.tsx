import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangePasswordModal } from '@/components/forms/ChangePasswordModal';
import { SignInModal } from '@/components/forms/SignInModal';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { authApi } from '@/api/authApi';
import { ApiError } from '@/utils/errors';

const SESSION_KEY = 'library_auth_session';
const reader = { email: 'reader@example.test', roles: ['MEMBER'] as const };

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ChangePasswordModal + AuthProvider session lifecycle', () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
  let authState: ReturnType<typeof useAuth>;
  let setOpenChangeModal: (open: boolean) => void;

  function Harness() {
    authState = useAuth();
    const [changeOpen, setChangeOpen] = useState(false);
    setOpenChangeModal = setChangeOpen;

    return (
      <>
        <ChangePasswordModal
          open={changeOpen}
          email={authState.user?.email}
          onClose={() => setChangeOpen(false)}
        />
        <SignInModal
          open={authState.signInModalOpen}
          initialMode={authState.signInMode}
          onClose={authState.closeSignInModal}
        />
      </>
    );
  }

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
    localStorage.clear();
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(authApi, 'refresh').mockRejectedValue(new ApiError(401, 'No session'));
    vi.spyOn(authApi, 'logout').mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('clears the revoked in-memory session, opens sign-in, and accepts the new password', async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <AuthProvider>
            <Harness />
          </AuthProvider>
        </ToastProvider>,
      );
    });

    // Initial sign-in keeps the access token in memory.
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ accessToken: 'token-v1', tokenType: 'Bearer', expiresInSeconds: 1800 }),
      )
      .mockResolvedValueOnce(Response.json(reader));

    await act(async () => {
      await authState.login(reader.email, 'OldPassword123!');
    });

    expect(authState.isAuthenticated).toBe(true);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();

    // 2. Open ChangePasswordModal and change password -> 204 clears session and opens SignInModal
    await act(async () => {
      setOpenChangeModal(true);
    });
    const currentInput = container.querySelector<HTMLInputElement>('#change-current-password')!;
    const newInput = container.querySelector<HTMLInputElement>('#change-new-password')!;
    const changeForm = currentInput.closest('form')!;

    await act(async () => {
      setNativeInputValue(currentInput, 'OldPassword123!');
      setNativeInputValue(newInput, 'NewStrongPass456!');
    });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await act(async () => {
      changeForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(authState.isAuthenticated).toBe(false);
    expect(authState.user).toBeNull();
    expect(authState.signInModalOpen).toBe(true);
    expect(authState.signInMode).toBe('login');

    const signInDialog = container.querySelector('dialog[open]');
    expect(signInDialog?.textContent).toContain('Sign in to Athenaeum');

    // 3. Signing back in with the new password restores an authenticated session cleanly
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ accessToken: 'token-v2', tokenType: 'Bearer', expiresInSeconds: 1800 }),
      )
      .mockResolvedValueOnce(Response.json(reader));

    const signInEmail = signInDialog!.querySelector<HTMLInputElement>('#signin-email')!;
    const signInPassword = signInDialog!.querySelector<HTMLInputElement>('#signin-password')!;
    const signInForm = signInDialog!.querySelector<HTMLFormElement>('form')!;

    await act(async () => {
      setNativeInputValue(signInEmail, reader.email);
      setNativeInputValue(signInPassword, 'NewStrongPass456!');
    });
    await act(async () => {
      signInForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(authState.isAuthenticated).toBe(true);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(container.querySelector('dialog[open]')).toBeNull();
  });
});
