import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WantToRead } from '@/hooks/useWantToRead';
import { BooksPage } from '@/pages/BooksPage';
import type { Book, HoldResponse } from '@/types/api';

const authState = {
  isAuthenticated: false,
  isStaff: false,
};

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: authState.isAuthenticated
      ? {
          email: authState.isStaff ? 'staff@library.local' : 'member@library.local',
          roles: authState.isStaff ? (['LIBRARIAN'] as const) : (['MEMBER'] as const),
        }
      : null,
    isAuthenticated: authState.isAuthenticated,
    isRestoring: false,
    sessionUnavailable: false,
    retrySession: vi.fn(),
    isStaff: authState.isStaff,
    isAdmin: false,
    isMember: authState.isAuthenticated && !authState.isStaff,
    signInModalOpen: false,
    signInMode: 'login' as const,
    openSignInModal: vi.fn(),
    openRegisterModal: vi.fn(),
    closeSignInModal: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

function buildCatalog(): Book[] {
  return Array.from({ length: 14 }, (_, idx) => {
    const id = idx + 1;
    const letter = String.fromCharCode(65 + idx);
    return {
      id,
      title: `Book ${letter}`,
      author: `Author ${letter}`,
      publicationYear: 2010 + idx,
      category: id % 2 === 0 ? 'Science' : 'Fiction',
      shelfLocation: `S-${id}`,
      available: id % 3 !== 0,
      reservedForPickup: id === 3,
      totalCopies: 2,
      availableCopies: id % 3 !== 0 ? 1 : 0,
      loanedCopies: id % 3 !== 0 ? 1 : 2,
      onHoldCopies: id === 3 ? 1 : 0,
      activeHoldCount: id === 3 ? 1 : 0,
    };
  });
}

describe('BooksPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    authState.isAuthenticated = false;
    authState.isStaff = false;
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

  it('supports filtering, sorting, grid/table toggling, and pagination across 14 books', async () => {
    const books = buildCatalog();
    const onSearchChange = vi.fn();

    await act(async () => {
      root.render(
        <BooksPage
          books={books}
          searchQuery=""
          onSearchChange={onSearchChange}
          searchInputRef={createRef()}
          loading={false}
          errorMsg={null}
          onRetry={vi.fn()}
          onAddBook={vi.fn()}
          onEditBook={vi.fn()}
          onDeleteBook={vi.fn()}
          onInspectBook={vi.fn()}
          onBorrowBook={vi.fn()}
        />,
      );
    });

    // Page 1 shows 12 books; clicking Next reveals the remaining 2
    expect(container.querySelectorAll('.catalog-card')).toHaveLength(12);
    expect(container.querySelector('.catalog-pagination-count')?.textContent).toContain('1–12 of 14 books');

    const nextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Next'),
    )!;
    await act(async () => {
      nextBtn.click();
    });
    expect(container.querySelectorAll('.catalog-card')).toHaveLength(2);
    expect(container.textContent).toContain('Book M');
    expect(container.textContent).toContain('Book N');

    // Filter by category and unavailable status
    const categorySelect = container.querySelector<HTMLSelectElement>('select[name="catalog-category"]')!;
    await act(async () => {
      categorySelect.value = 'Science';
      categorySelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const statusSelect = container.querySelector<HTMLSelectElement>('select[name="catalog-status"]')!;
    await act(async () => {
      statusSelect.value = 'borrowed';
      statusSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Books in Science (even IDs) that are unavailable (divisible by 3): Book F (6), Book L (12)
    expect(container.querySelectorAll('.catalog-card')).toHaveLength(2);
    expect(container.querySelector('.filter-summary-bar')?.textContent).toContain('Filtered to 2 books');

    // Sort by newest year first -> Book L (2021) appears before Book F (2015)
    const sortSelect = container.querySelector<HTMLSelectElement>('select[name="catalog-sort"]')!;
    await act(async () => {
      sortSelect.value = 'year-desc';
      sortSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const titles = Array.from(container.querySelectorAll('.catalog-card-title')).map((el) => el.textContent);
    expect(titles).toEqual(['Book L', 'Book F']);

    // Switch to List (table) view
    const listViewBtn = container.querySelector<HTMLButtonElement>('button[aria-label="List view"]')!;
    await act(async () => {
      listViewBtn.click();
    });
    expect(container.querySelector('table.data-table')).not.toBeNull();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);

    // Clear Filters restores full catalog
    const clearBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Clear Filters',
    )!;
    await act(async () => {
      clearBtn.click();
    });
    expect(onSearchChange).toHaveBeenCalledWith('');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(12);
  });

  it('renders guest, member, and staff actions accurately', async () => {
    const availBook: Book = {
      id: 1,
      title: 'Clean Code',
      author: 'Robert C. Martin',
      publicationYear: 2008,
      available: true,
    };
    const waitingBook: Book = {
      id: 2,
      title: 'DDIA',
      author: 'Martin Kleppmann',
      publicationYear: 2017,
      available: false,
    };
    const heldBook: Book = {
      id: 3,
      title: 'Refactoring',
      author: 'Martin Fowler',
      publicationYear: 2018,
      available: false,
      reservedForPickup: true,
    };
    const myHold: HoldResponse = {
      id: 90,
      bookId: 3,
      bookTitle: 'Refactoring',
      bookAuthor: 'Martin Fowler',
      bookIsbn: null,
      bookCoverUrl: null,
      memberId: 7,
      memberName: 'Member',
      memberEmail: 'member@library.local',
      status: 'READY_FOR_PICKUP',
      queuePosition: 0,
      placedAt: '2026-12-01T00:00:00Z',
      readyAt: '2026-12-02T00:00:00Z',
      expiresOn: '2026-12-05',
    };

    const toggle = vi.fn().mockResolvedValue(undefined);
    const wantToRead: WantToRead = {
      books: [availBook],
      ready: true,
      busy: new Set<number>(),
      error: '',
      toggle,
      retry: vi.fn(),
    };
    const onBorrowBook = vi.fn();
    const onPlaceHold = vi.fn().mockResolvedValue(undefined);
    const onEditBook = vi.fn();
    const onDeleteBook = vi.fn();
    const onReviewSuggestions = vi.fn();
    const onSuggestBook = vi.fn();

    // 1. Guest view
    await act(async () => {
      root.render(
        <BooksPage
          books={[availBook, waitingBook]}
          searchQuery=""
          onSearchChange={vi.fn()}
          searchInputRef={createRef()}
          loading={false}
          errorMsg={null}
          onRetry={vi.fn()}
          onAddBook={vi.fn()}
          onEditBook={onEditBook}
          onDeleteBook={onDeleteBook}
          onInspectBook={vi.fn()}
          onBorrowBook={onBorrowBook}
        />,
      );
    });
    const signInBorrow = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sign in to borrow Clean Code"]',
    )!;
    expect(signInBorrow.textContent).toBe('Sign In to Borrow');
    await act(async () => {
      signInBorrow.click();
    });
    expect(onBorrowBook).toHaveBeenCalledWith(availBook);

    // 2. Member view with Want to Read + Ready hold + Place Hold
    authState.isAuthenticated = true;
    authState.isStaff = false;
    await act(async () => {
      root.render(
        <BooksPage
          books={[availBook, waitingBook, heldBook]}
          wantToRead={wantToRead}
          myActiveHolds={[myHold]}
          searchQuery=""
          onSearchChange={vi.fn()}
          searchInputRef={createRef()}
          loading={false}
          errorMsg={null}
          onRetry={vi.fn()}
          onAddBook={vi.fn()}
          onEditBook={onEditBook}
          onDeleteBook={onDeleteBook}
          onInspectBook={vi.fn()}
          onBorrowBook={onBorrowBook}
          onPlaceHold={onPlaceHold}
        />,
      );
    });

    expect(container.textContent).toContain('Ready for you');
    const saveBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Want to Read: Clean Code"]',
    )!;
    expect(saveBtn.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      saveBtn.click();
    });
    expect(toggle).toHaveBeenCalledWith(availBook);

    const holdBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Place Hold',
    )!;
    await act(async () => {
      holdBtn.click();
    });
    expect(onPlaceHold).toHaveBeenCalledWith(waitingBook);

    // Empty search offers Suggest a Book for non-staff
    await act(async () => {
      root.render(
        <BooksPage
          books={[availBook]}
          searchQuery="Missing Book"
          onSearchChange={vi.fn()}
          searchInputRef={createRef()}
          loading={false}
          errorMsg={null}
          onRetry={vi.fn()}
          onSuggestBook={onSuggestBook}
          onAddBook={vi.fn()}
          onEditBook={onEditBook}
          onDeleteBook={onDeleteBook}
          onInspectBook={vi.fn()}
          onBorrowBook={onBorrowBook}
        />,
      );
    });
    const suggestBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Suggest a Book',
    )!;
    await act(async () => {
      suggestBtn.click();
    });
    expect(onSuggestBook).toHaveBeenCalledWith('Missing Book');

    // 3. Staff view
    authState.isStaff = true;
    await act(async () => {
      root.render(
        <BooksPage
          books={[availBook, heldBook]}
          searchQuery=""
          onSearchChange={vi.fn()}
          searchInputRef={createRef()}
          loading={false}
          errorMsg={null}
          onRetry={vi.fn()}
          onReviewSuggestions={onReviewSuggestions}
          onAddBook={vi.fn()}
          onEditBook={onEditBook}
          onDeleteBook={onDeleteBook}
          onInspectBook={vi.fn()}
          onBorrowBook={onBorrowBook}
        />,
      );
    });

    const reviewBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Reader suggestions',
    )!;
    await act(async () => {
      reviewBtn.click();
    });
    expect(onReviewSuggestions).toHaveBeenCalledTimes(1);

    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Borrow Refactoring"]')?.textContent,
    ).toBe('Pickup');

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Edit Clean Code"]')!.click();
      container.querySelector<HTMLButtonElement>('button[aria-label="Delete Clean Code"]')!.click();
    });
    expect(onEditBook).toHaveBeenCalledWith(availBook);
    expect(onDeleteBook).toHaveBeenCalledWith(availBook);
  });

  it('shows loading skeletons, error retry banners, and empty-catalog staff Add Book CTA', async () => {
    authState.isAuthenticated = true;
    authState.isStaff = true;
    const onRetry = vi.fn();
    const onAddBook = vi.fn();
    const retryWant = vi.fn();

    await act(async () => {
      root.render(
        <BooksPage
          books={[]}
          searchQuery=""
          onSearchChange={vi.fn()}
          searchInputRef={createRef()}
          loading={true}
          errorMsg={null}
          onRetry={onRetry}
          onAddBook={onAddBook}
          onEditBook={vi.fn()}
          onDeleteBook={vi.fn()}
          onInspectBook={vi.fn()}
          onBorrowBook={vi.fn()}
        />,
      );
    });
    expect(container.textContent).toContain('Loading the collection…');

    await act(async () => {
      root.render(
        <BooksPage
          books={[]}
          wantToRead={{
            books: [],
            ready: false,
            busy: new Set(),
            error: 'Saved list unavailable',
            toggle: vi.fn(),
            retry: retryWant,
          }}
          searchQuery=""
          onSearchChange={vi.fn()}
          searchInputRef={createRef()}
          loading={false}
          errorMsg="Catalog failed to load"
          onRetry={onRetry}
          onAddBook={onAddBook}
          onEditBook={vi.fn()}
          onDeleteBook={vi.fn()}
          onInspectBook={vi.fn()}
          onBorrowBook={vi.fn()}
        />,
      );
    });

    const retryButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="alert"] button'),
    );
    expect(retryButtons).toHaveLength(2);
    await act(async () => {
      retryButtons[0].click();
      retryButtons[1].click();
    });
    expect(retryWant).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);

    const addBookBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Book'),
    )!;
    await act(async () => {
      addBookBtn.click();
    });
    expect(onAddBook).toHaveBeenCalledTimes(1);
  });
});
