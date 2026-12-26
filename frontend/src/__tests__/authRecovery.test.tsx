import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { authApi } from '@/api/authApi';
import { apiRequest } from '@/api/httpClient';
import { ApiError } from '@/utils/errors';

const reader = { email: 'reader@example.test', roles: ['MEMBER'] as ['MEMBER'] };
const token = { accessToken: 'reader-token', tokenType: 'Bearer', expiresInSeconds: 900 };
let auth: ReturnType<typeof useAuth>;
let root: Root;
const fetchMock = vi.fn<typeof fetch>();

function Consumer() {
  auth = useAuth();
  return null;
}

async function mount() {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<AuthProvider><Consumer /></AuthProvider>));
}

async function login() {
  await act(async () => { await auth.login(reader.email, 'fixture'); });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  vi.spyOn(authApi, 'refresh').mockRejectedValue(new ApiError(401, 'No session'));
  vi.spyOn(authApi, 'login').mockResolvedValue(token);
  vi.spyOn(authApi, 'getMe').mockResolvedValue(reader);
  vi.spyOn(authApi, 'logout').mockResolvedValue(undefined);
});

afterEach(() => {
  act(() => root.unmount());
  fetchMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('keeps access tokens out of browser storage after login', async () => {
  localStorage.setItem('library_auth_session', 'old-token');
  await mount();
  await login();
  expect(auth.user).toEqual(reader);
  expect(authApi.getMe).toHaveBeenCalledWith(token.accessToken, expect.any(AbortSignal));
  expect(localStorage.getItem('library_auth_session')).toBeNull();
});

it('restores identity from the refresh cookie after reload', async () => {
  vi.mocked(authApi.refresh).mockResolvedValue(token);
  await mount();
  expect(auth.user).toEqual(reader);
  expect(authApi.refresh).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('library_auth_session')).toBeNull();
});

it('offers retry when refresh is temporarily unavailable', async () => {
  vi.mocked(authApi.refresh).mockRejectedValueOnce(new ApiError(503, 'Unavailable'))
    .mockResolvedValueOnce(token);
  await mount();
  expect(auth.sessionUnavailable).toBe(true);
  expect(auth.user).toBeNull();
  await act(async () => { await auth.retrySession(); });
  expect(auth.user).toEqual(reader);
});

it('rotates an expired access token and retries the interrupted request', async () => {
  await mount();
  await login();
  vi.mocked(authApi.refresh).mockResolvedValue({ ...token, accessToken: 'rotated-token' });
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  await act(async () => {
    expect(await apiRequest('/api/me/bookshelf')).toEqual({ ok: true });
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect((fetchMock.mock.calls[1][1] as RequestInit).headers).toMatchObject({
    Authorization: 'Bearer rotated-token',
  });
  expect(auth.user).toEqual(reader);
});

it('keeps the session after a staff permission denial', async () => {
  await mount();
  await login();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(apiRequest('/api/admin/users')).rejects.toMatchObject({ status: 403 });
  expect(auth.user).toEqual(reader);
});

it('revokes the refresh cookie on logout', async () => {
  await mount();
  await login();
  act(() => auth.logout());
  expect(auth.user).toBeNull();
  expect(authApi.logout).toHaveBeenCalledOnce();
});

it('opens linked account dialogs after refresh finds no session', async () => {
  window.history.replaceState(null, '', '/?auth=forgot#bookshelf');
  await mount();
  expect(auth.signInModalOpen).toBe(true);
  expect(auth.signInMode).toBe('forgot');
  expect(window.location.search).toBe('');
});
