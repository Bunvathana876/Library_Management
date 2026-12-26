import { parseProblemDetail } from '@/utils/errors';

type TokenProvider = () => string | null;
type UnauthorizedHandler = (failedToken: string) => Promise<string | null> | void;

let getToken: TokenProvider = () => null;
let onUnauthorized: UnauthorizedHandler = () => {};

export function configureHttpClient(options: {
  getToken: TokenProvider;
  onUnauthorized: UnauthorizedHandler;
}): void {
  getToken = options.getToken;
  onUnauthorized = options.onUnauthorized;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  accessToken?: string;
  skipUnauthorizedHandler?: boolean;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    auth = true,
    skipUnauthorizedHandler = false,
    signal,
  } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const token = auth ? options.accessToken ?? getToken() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response = await fetch(path, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal,
    credentials: 'same-origin',
  });

  if (response.status === 401 && token && token === getToken()
      && !signal?.aborted && !skipUnauthorizedHandler) {
    const refreshed = await onUnauthorized(token);
    if (refreshed) {
      response = await fetch(path, {
        method, headers: { ...headers, Authorization: `Bearer ${refreshed}` },
        body: body !== undefined ? JSON.stringify(body) : undefined, signal,
        credentials: 'same-origin',
      });
    }
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    throw parseProblemDetail(response.status, parsed);
  }

  return parsed as T;
}
