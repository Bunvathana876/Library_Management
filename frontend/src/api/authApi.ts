import { apiRequest } from '@/api/httpClient';
import type {
  AuthUser,
  ChangePasswordRequest,
  LoginRequest,
  LoginResponse,
} from '@/types/api';

export const authApi = {
  refresh(signal?: AbortSignal): Promise<LoginResponse> {
    return apiRequest<LoginResponse>('/api/auth/refresh', {
      method: 'POST', auth: false, signal, skipUnauthorizedHandler: true,
    });
  },

  logout(): Promise<void> {
    return apiRequest<void>('/api/auth/logout', {
      method: 'POST', auth: false, skipUnauthorizedHandler: true,
    });
  },
  login(request: LoginRequest, signal?: AbortSignal): Promise<LoginResponse> {
    return apiRequest<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: request,
      signal,
      auth: false,
      skipUnauthorizedHandler: true,
    });
  },

  register(request: { email: string }): Promise<void> {
    return apiRequest<void>('/api/auth/register', {
      method: 'POST',
      body: request,
      auth: false,
      skipUnauthorizedHandler: true,
    });
  },

  resend(email: string) {
    return apiRequest<void>('/api/auth/resend', {method: 'POST', body: {email}, auth: false});
  },
  verify(token: string, fullName: string, password: string) {
    return apiRequest<{status: 'ACTIVE' | 'STAFF_APPROVAL' | 'SIGN_IN'}>('/api/auth/verify',
      {method: 'POST', body: {token, fullName, password}, auth: false});
  },

  forgotPassword(email: string): Promise<void> {
    return apiRequest<void>('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      auth: false,
      skipUnauthorizedHandler: true,
    });
  },

  resetPassword(token: string, password: string): Promise<void> {
    return apiRequest<void>('/api/auth/reset-password', {
      method: 'POST',
      body: { token, password },
      auth: false,
      skipUnauthorizedHandler: true,
    });
  },

  changePassword(request: ChangePasswordRequest): Promise<void> {
    return apiRequest<void>('/api/auth/change-password', {
      method: 'POST',
      body: request,
      auth: true,
      skipUnauthorizedHandler: true,
    });
  },

  getMe(accessToken: string, signal: AbortSignal): Promise<AuthUser> {
    return apiRequest<AuthUser>('/api/auth/me', {
      method: 'GET',
      accessToken,
      skipUnauthorizedHandler: true,
      signal,
    });
  },
};
