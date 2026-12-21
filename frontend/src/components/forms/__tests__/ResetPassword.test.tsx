import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/api/authApi';
import { ApiError } from '@/utils/errors';
import { ResetPassword } from '../ResetPassword';

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('ResetPassword', () => {
  let root: Root;
  let host: HTMLDivElement;
  const token = 'r'.repeat(43);

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('rejects malformed reset links before rendering credential inputs', async () => {
    await act(async () => root.render(<ResetPassword token="not-valid" />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('invalid');
    expect(host.querySelector('input')).toBeNull();
    expect(host.querySelector('a')?.href).toContain('auth=forgot');
  });

  it('submits a valid password, toggles visibility, and links back to sign-in on success', async () => {
    const resetSpy = vi.spyOn(authApi, 'resetPassword').mockResolvedValue(undefined);
    await act(async () => root.render(<ResetPassword token={token} />));

    const input = host.querySelector<HTMLInputElement>('#reset-new-password')!;
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!;
    expect(input.type).toBe('password');

    await act(async () => toggle.click());
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    await act(async () => setNativeInputValue(input, 'UpdatedLibraryPass123!'));
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(resetSpy).toHaveBeenCalledExactlyOnceWith(token, 'UpdatedLibraryPass123!');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('password has been updated');
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('a')?.href).toContain('auth=login');
  });

  it('shows expired state linking to forgot-password when server returns 410 Gone', async () => {
    vi.spyOn(authApi, 'resetPassword').mockRejectedValue(new ApiError(410, 'Expired'));
    await act(async () => root.render(<ResetPassword token={token} />));

    const input = host.querySelector<HTMLInputElement>('#reset-new-password')!;
    await act(async () => setNativeInputValue(input, 'UpdatedLibraryPass123!'));
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('expired');
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('a')?.href).toContain('auth=forgot');
  });

  it('blocks short or oversized UTF-8 passwords before calling the API', async () => {
    const resetSpy = vi.spyOn(authApi, 'resetPassword').mockResolvedValue(undefined);
    await act(async () => root.render(<ResetPassword token={token} />));

    const input = host.querySelector<HTMLInputElement>('#reset-new-password')!;
    const form = host.querySelector('form')!;

    await act(async () => setNativeInputValue(input, 'too-short'));
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(resetSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('At least 12 characters');

    await act(async () => setNativeInputValue(input, 'a'.repeat(70) + 'ក'));
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(resetSpy).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('72 UTF-8 bytes');
  });

  it('keeps the form visible and shows error copy on non-410 server errors', async () => {
    vi.spyOn(authApi, 'resetPassword').mockRejectedValue(new ApiError(429, 'Try again later'));
    await act(async () => root.render(<ResetPassword token={token} />));

    const input = host.querySelector<HTMLInputElement>('#reset-new-password')!;
    await act(async () => setNativeInputValue(input, 'UpdatedLibraryPass123!'));
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Try again later');
    expect(host.querySelector('form')).not.toBeNull();
  });
});
