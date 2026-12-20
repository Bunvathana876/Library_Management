import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memberPortalApi } from '@/api/memberPortalApi';
import { useWantToRead, type WantToRead } from '@/hooks/useWantToRead';
import type { Book } from '@/types/api';

const mockNotify = vi.fn();

vi.mock('@/context/ToastContext', () => ({
  useToast: () => ({ notify: mockNotify }),
}));

const sampleBook: Book = {
  id: 10,
  title: 'Refactoring',
  author: 'Martin Fowler',
  publicationYear: 2018,
  available: true,
};

const secondBook: Book = {
  id: 20,
  title: 'Clean Code',
  author: 'Robert C. Martin',
  publicationYear: 2008,
  available: true,
};

describe('useWantToRead', () => {
  let container: HTMLDivElement;
  let root: Root;
  let hookState: WantToRead;

  function Harness({ owner }: { owner?: string }) {
    hookState = useWantToRead(owner);
    return null;
  }

  beforeAll(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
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

  it('loads saved books for an owner and resets cleanly when owner clears or changes', async () => {
    const getSpy = vi
      .spyOn(memberPortalApi, 'getWantToRead')
      .mockResolvedValueOnce([sampleBook])
      .mockResolvedValueOnce([secondBook]);

    await act(async () => {
      root.render(<Harness owner="alice@library.local" />);
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(hookState.ready).toBe(true);
    expect(hookState.books).toEqual([sampleBook]);

    // Clear owner -> immediately resets without fetching
    await act(async () => {
      root.render(<Harness owner={undefined} />);
    });
    expect(hookState.ready).toBe(false);
    expect(hookState.books).toEqual([]);
    expect(getSpy).toHaveBeenCalledTimes(1);

    // Switch to another owner -> loads new list
    await act(async () => {
      root.render(<Harness owner="bob@library.local" />);
    });
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(hookState.ready).toBe(true);
    expect(hookState.books).toEqual([secondBook]);
  });

  it('adds and removes books via toggle while ignoring duplicate concurrent clicks', async () => {
    vi.spyOn(memberPortalApi, 'getWantToRead').mockResolvedValue([]);

    let resolveSave!: () => void;
    const setSpy = vi
      .spyOn(memberPortalApi, 'setWantToRead')
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSave = resolve;
          }),
      )
      .mockResolvedValueOnce(undefined);

    await act(async () => {
      root.render(<Harness owner="alice@library.local" />);
    });

    // Two concurrent toggle calls while pending -> only one API request sent
    await act(async () => {
      void hookState.toggle(sampleBook);
      void hookState.toggle(sampleBook);
    });
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith(10, true, expect.any(AbortSignal));
    expect(hookState.busy.has(10)).toBe(true);

    await act(async () => {
      resolveSave();
    });
    expect(hookState.busy.has(10)).toBe(false);
    expect(hookState.books).toEqual([sampleBook]);
    expect(mockNotify).toHaveBeenCalledWith({
      variant: 'success',
      title: 'Added to Want to Read',
      message: 'Refactoring',
    });

    // Toggle again -> removes book
    await act(async () => {
      await hookState.toggle(sampleBook);
    });
    expect(setSpy).toHaveBeenCalledWith(10, false, expect.any(AbortSignal));
    expect(hookState.books).toEqual([]);
    expect(mockNotify).toHaveBeenCalledWith({
      variant: 'success',
      title: 'Removed from Want to Read',
      message: 'Refactoring',
    });
  });

  it('captures load failures and recovers on retry', async () => {
    const getSpy = vi
      .spyOn(memberPortalApi, 'getWantToRead')
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce([sampleBook]);

    await act(async () => {
      root.render(<Harness owner="alice@library.local" />);
    });

    expect(hookState.ready).toBe(false);
    expect(hookState.error).toBe('Network offline');

    await act(async () => {
      hookState.retry();
    });

    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(hookState.error).toBe('');
    expect(hookState.ready).toBe(true);
    expect(hookState.books).toEqual([sampleBook]);
  });
});
