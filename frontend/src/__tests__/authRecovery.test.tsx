import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/api/httpClient';

const key = 'library_auth_session';
const reader = { email: 'reader@example.test', roles: ['MEMBER'] };
const token = { accessToken: 'reader-token', expiresInSeconds: 1800 };
const fetchMock = vi.fn<typeof fetch>();
let auth: ReturnType<typeof useAuth>;
let root: Root;

function Consumer() {
  auth = useAuth();
  return null;
}
async function mount() {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<AuthProvider><Consumer /></AuthProvider>));
}
function storeSession(expiresAt = Date.now() + 60000) {
  localStorage.setItem(key, JSON.stringify({ accessToken: token.accessToken, expiresAt }));
}
async function login() {
  fetchMock.mockResolvedValueOnce(Response.json(token)).mockImplementation(() => Promise.resolve(Response.json(reader)));
  await act(async () => { await auth.login(reader.email, 'fixture'); });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  localStorage.clear();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

it('preserves the signed-in session across a reload with a 503 and verifies it on retry', async () => {
  await mount();
  await login();
  const saved = localStorage.getItem(key);
  expect(saved).toBeTruthy();
  act(() => root.unmount());
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await mount();
  expect(localStorage.getItem(key)).toBe(saved);
  expect(auth.user).toBeNull();
  expect(auth.isMember).toBe(false);
  await act(async () => { await auth.retrySession(); });
  expect(auth.user).toEqual(reader);
  expect(localStorage.getItem(key)).toBe(saved);
});

it('verifies the identity exactly once during login', async () => {
  await mount();
  await login();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/login', '/api/auth/me']);
  expect(auth.isMember).toBe(true);
});

it('restores a valid session on reload', async () => {
  storeSession();
  fetchMock.mockResolvedValueOnce(Response.json(reader));
  await mount();
  expect(auth.user).toEqual(reader);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([401, 403])('clears credentials when identity verification returns %i', async status => {
  storeSession();
  fetchMock.mockResolvedValueOnce(new Response(null, { status }));
  await mount();
  expect(localStorage.getItem(key)).toBeNull();
  expect(auth.user).toBeNull();
});

it('retains credentials on a network timeout and offers retry without granting access', async () => {
  storeSession();
  fetchMock.mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));
  await mount();
  expect(auth.sessionUnavailable).toBe(true);
  expect(auth.isAuthenticated).toBe(false);
  expect(localStorage.getItem(key)).toBeTruthy();
});

it('discards an expired stored session before making requests', async () => {
  storeSession(Date.now() - 100);
  await mount();
  expect(localStorage.getItem(key)).toBeNull();
  expect(auth.isAuthenticated).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('ignores a late identity response after logout', async () => {
  storeSession();
  let finish!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await mount();
  expect(auth.isAuthenticated).toBe(false);
  act(() => auth.logout());
  await act(async () => finish(Response.json(reader)));
  expect(auth.user).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
});

it('keeps an authenticated session after a permission denial on a protected resource', async () => {
  await mount();
  await login();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(apiRequest('/api/admin/users')).rejects.toMatchObject({ status: 403 });
  expect(auth.user).toEqual(reader);
  expect(localStorage.getItem(key)).toBeTruthy();
});

it('ignores a delayed 401 from an earlier signed-in account', async () => {
  await mount();
  await login();
  let finish!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const oldRequest = apiRequest('/api/me/bookshelf');
  act(() => auth.logout());
  const next = { email: 'staff@example.test', roles: ['LIBRARIAN'] };
  fetchMock.mockResolvedValueOnce(Response.json({ ...token, accessToken: 'staff-token' }))
    .mockResolvedValueOnce(Response.json(next));
  await act(async () => { await auth.login(next.email, 'fixture'); });
  await act(async () => {
    finish(new Response(null, { status: 401 }));
    await expect(oldRequest).rejects.toMatchObject({ status: 401 });
  });
  expect(auth.user).toEqual(next);
  expect(auth.isStaff).toBe(true);
  expect(auth.isAdmin).toBe(false);
});

it('cannot reestablish a session when a login response arrives after logout', async () => {
  await mount();
  let finish!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const pending = auth.login(reader.email, 'fixture');
  act(() => auth.logout());
  await act(async () => {
    finish(Response.json(token));
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  expect(auth.user).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('opens the sign-in modal in forgot mode when loaded with ?auth=forgot', async () => {
  window.history.replaceState(null, '', '/?auth=forgot#bookshelf');
  await mount();
  expect(auth.signInModalOpen).toBe(true);
  expect(auth.signInMode).toBe('forgot');
  expect(window.location.search).toBe('');
});
