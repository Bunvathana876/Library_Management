import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { booksApi } from '@/api/booksApi';
import {
  MyBookSuggestions,
  SuggestBookForm,
  SuggestionInbox,
} from '@/components/forms/BookSuggestions';
import { ApiError } from '@/utils/errors';

const mockNotify = vi.fn();

vi.mock('@/context/ToastContext', () => ({
  useToast: () => ({ notify: mockNotify }),
}));

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('BookSuggestions components', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  beforeEach(() => {
    mockNotify.mockClear();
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

  it('validates SuggestBookForm, prevents duplicate concurrent submissions, and shows API errors', async () => {
    let resolveSubmit!: () => void;
    const suggestSpy = vi
      .spyOn(booksApi, 'suggestBook')
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSubmit = resolve;
          }),
      )
      .mockRejectedValueOnce(new ApiError(409, 'This title was already suggested'));
    const onClose = vi.fn();

    await act(async () => {
      root.render(<SuggestBookForm initialTitle="The Left Hand of Darkness" onClose={onClose} />);
    });

    const inputs = container.querySelectorAll<HTMLInputElement>('dialog input');
    const titleInput = inputs[0];
    const authorInput = inputs[1];
    const form = container.querySelector('form')!;
    expect(titleInput.value).toBe('The Left Hand of Darkness');

    // Blank author triggers client validation
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(suggestSpy).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Enter both the title and the author.',
    );

    // Fill author and dispatch two rapid submits -> only 1 call while pending
    await act(async () => {
      setNativeInputValue(authorInput, 'Ursula K. Le Guin');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(suggestSpy).toHaveBeenCalledExactlyOnceWith(
      'The Left Hand of Darkness',
      'Ursula K. Le Guin',
    );

    await act(async () => {
      resolveSubmit();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith({
      variant: 'success',
      title: 'Suggestion sent to the library',
      message: 'The Left Hand of Darkness',
    });

    // Second submission failure renders error alert without closing
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'This title was already suggested',
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('handles loading, error retry, empty, and add-to-catalog states in SuggestionInbox', async () => {
    let finishInitial!: (items: Array<{ id: number; title: string; author: string }>) => void;
    const pendingSpy = vi
      .spyOn(booksApi, 'pendingSuggestions')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishInitial = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce([]);

    const onAdd = vi.fn();

    await act(async () => {
      root.render(<SuggestionInbox onAdd={onAdd} onClose={vi.fn()} />);
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Loading suggestions…');

    await act(async () => {
      finishInitial([{ id: 3, title: 'Dune', author: 'Frank Herbert' }]);
    });
    expect(container.textContent).toContain('Dune');

    const addBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add Dune to catalog"]',
    )!;
    await act(async () => {
      addBtn.click();
    });
    expect(onAdd).toHaveBeenCalledWith({ id: 3, title: 'Dune', author: 'Frank Herbert' });

    // Re-mount to verify error -> Retry -> empty state
    await act(async () => {
      root.render(<SuggestionInbox key="second" onAdd={onAdd} onClose={vi.fn()} />);
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Network down');

    const retryBtn = Array.from(container.querySelectorAll('[role="alert"] button')).find(
      (b) => b.textContent === 'Retry',
    ) as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });
    expect(pendingSpy).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain('No pending suggestions.');
  });

  it('renders MyBookSuggestions loading, error retry, empty, and status badge states', async () => {
    let finishFirst!: (items: Array<{ id: number; title: string; author: string | null; status: 'PENDING' | 'ADDED'; bookId: number | null }>) => void;
    const mySpy = vi
      .spyOn(booksApi, 'mySuggestions')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
      )
      .mockRejectedValueOnce(new ApiError(500, 'Lookup failed'))
      .mockResolvedValueOnce([]);

    await act(async () => {
      root.render(<MyBookSuggestions />);
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Loading your suggestions…',
    );

    await act(async () => {
      finishFirst([
        { id: 1, title: 'Pending Book', author: 'A. Author', status: 'PENDING', bookId: null },
        { id: 2, title: 'Added Book', author: 'B. Author', status: 'ADDED', bookId: 88 },
      ]);
    });
    expect(container.textContent).toContain('Pending Book');
    expect(container.textContent).toContain('Pending');
    expect(container.textContent).toContain('Added to catalog');
    expect(container.querySelector('a[href="#books/88"]')?.textContent).toBe('Added Book');

    // Re-mount to verify error -> Retry -> empty state
    await act(async () => {
      root.render(<MyBookSuggestions key="retry-check" />);
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Lookup failed');

    const retryBtn = Array.from(container.querySelectorAll('[role="alert"] button')).find(
      (b) => b.textContent === 'Retry',
    ) as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });
    expect(mySpy).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain('No suggestions yet.');
  });

  it('dismisses a reader suggestion after confirmation', async () => {
    vi.spyOn(booksApi, 'pendingSuggestions').mockResolvedValue([
      { id: 4, title: 'Dune', author: 'Frank Herbert' },
    ]);
    const dismiss = vi.spyOn(booksApi, 'dismissSuggestion').mockResolvedValue(undefined);
    await act(async () => root.render(<SuggestionInbox onAdd={vi.fn()} onClose={vi.fn()} />));
    const button = [...container.querySelectorAll('button')].find(b => b.textContent === 'Dismiss')!;
    await act(async () => button.click());
    const confirm = [...container.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(
      b => b.textContent === 'Dismiss suggestion')!;
    await act(async () => confirm.click());
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(4);
    expect(container.textContent).toContain('No pending suggestions.');
  });
});
