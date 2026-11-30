import { apiRequest } from '@/api/httpClient';
import type { Book, LoanResponse, MemberBookshelfResponse } from '@/types/api';

export const memberPortalApi = {
  getWantToRead(signal?: AbortSignal): Promise<Book[]> {
    return apiRequest<Book[]>('/api/me/want-to-read', { signal });
  },

  setWantToRead(bookId: number, saved: boolean, signal?: AbortSignal): Promise<void> {
    return apiRequest<void>(`/api/me/want-to-read/${bookId}`, { method: saved ? 'PUT' : 'DELETE', signal });
  },

  borrowBook(bookId: number): Promise<LoanResponse> {
    return apiRequest<LoanResponse>('/api/me/loans', {
      method: 'POST',
      body: { bookId },
    });
  },

  getBookshelf(signal?: AbortSignal): Promise<MemberBookshelfResponse> {
    return apiRequest<MemberBookshelfResponse>('/api/me/bookshelf', {
      method: 'GET',
      signal,
    });
  },

  renewOwnLoan(loanId: number): Promise<LoanResponse> {
    return apiRequest<LoanResponse>(`/api/me/loans/${loanId}/renew`, {
      method: 'POST',
    });
  },
};
