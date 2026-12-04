import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { VerifyRegistration } from '../VerifyRegistration';
import { authApi } from '@/api/authApi';
import { ApiError } from '@/utils/errors';

let root: Root;
let host: HTMLDivElement;
const token = 'v'.repeat(43);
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
async function submit() {
  await act(async () => root.render(<VerifyRegistration token={token} />));
  host.querySelector<HTMLInputElement>('[name=fullName]')!.value = 'Reader';
  host.querySelector<HTMLInputElement>('[name=password]')!.value =
    'Chosen after verification';
  await act(async () =>
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  );
  expect(authApi.verify).toHaveBeenCalledWith(
    token,
    'Reader',
    'Chosen after verification',
  );
}
it.each([
  ['ACTIVE', 'Your account is active'],
  ['STAFF_APPROVAL', 'circulation desk'],
  ['SIGN_IN', 'existing password'],
] as const)('shows the %s completion state', async (status, text) => {
  vi.spyOn(authApi, 'verify').mockResolvedValue({ status });
  await submit();
  expect(host.querySelector('[role=status]')?.textContent).toContain(text);
  expect(host.querySelector('form')).toBeNull();
});
it('offers another link after expiration', async () => {
  vi.spyOn(authApi, 'verify').mockRejectedValue(new ApiError(410, 'Expired'));
  await submit();
  expect(host.querySelector('[role=alert]')?.textContent).toContain('expired');
  expect(host.querySelector('a')?.href).toContain('auth=register');
});
it('rejects malformed links before collecting credentials', async () => {
  await act(async () => root.render(<VerifyRegistration token="invalid" />));
  expect(host.querySelector('[role=alert]')?.textContent).toContain('invalid');
  expect(host.querySelector('input')).toBeNull();
});
it('rejects an oversized Unicode password before verification', async () => {
  const verify = vi.spyOn(authApi, 'verify').mockResolvedValue({ status: 'ACTIVE' });
  await act(async () => root.render(<VerifyRegistration token={token} />));
  host.querySelector<HTMLInputElement>('[name=fullName]')!.value = 'Reader';
  host.querySelector<HTMLInputElement>('[name=password]')!.value = 'a'.repeat(70) + 'ក';
  await act(async () =>
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  );
  expect(verify).not.toHaveBeenCalled();
  expect(host.querySelector('[role=alert]')?.textContent).toContain('72 UTF-8 bytes');
});
