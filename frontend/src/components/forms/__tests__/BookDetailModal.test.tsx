import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { booksApi } from '@/api/booksApi';
import { configureHttpClient } from '@/api/httpClient';
import { ToastProvider } from '@/context/ToastContext';
import type { BookCopyResponse } from '@/types/api';
import { BookDetailModal } from '../BookDetailModal';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, isStaff: true }) }));
vi.mock('@/components/ui/ModalDialog', () => ({
  ModalDialog: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/ui/QrCodeCanvas', () => ({ QrCodeCanvas: () => null }));

it('sends only the selected status even when copy metadata is displayed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const copy: BookCopyResponse = {
    id: 2, bookId: 1, barcode: 'COPY-2', status: 'AVAILABLE',
    shelfLocation: 'Shelf A', conditionNotes: 'Hardcover', createdAt: '2026-01-01T00:00:00Z',
  };
  vi.spyOn(booksApi, 'getBook').mockResolvedValue({
    id: 1, title: 'Test book', author: 'Library', publicationYear: 2026, available: true,
  });
  configureHttpClient({ getToken: () => 'staff-token', onUnauthorized: vi.fn() });
  const fetchInventory = vi.fn().mockImplementation(() => Promise.resolve(Response.json([copy])));
  vi.stubGlobal('fetch', fetchInventory);
  const update = vi.spyOn(booksApi, 'updateCopy').mockResolvedValue({ ...copy, status: 'DAMAGED' });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <ToastProvider>
        <BookDetailModal bookId={1} onClose={vi.fn()} onEdit={vi.fn()} onBorrow={vi.fn()} onDelete={vi.fn()} />
      </ToastProvider>,
    ));
    expect(fetchInventory).toHaveBeenCalledWith('/api/books/1/copies', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer staff-token' }),
    }));
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Condition status for COPY-2"]')!;
    await act(async () => {
      select.value = 'DAMAGED';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(update).toHaveBeenCalledExactlyOnceWith(1, 2, { status: 'DAMAGED' });
  } finally {
    act(() => root.unmount());
    configureHttpClient({ getToken: () => null, onUnauthorized: vi.fn() });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
