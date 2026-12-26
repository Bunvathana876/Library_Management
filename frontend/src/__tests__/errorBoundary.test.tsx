import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

function ExplodingView(): never {
  throw new Error('Synthetic render failure');
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('catches render errors and triggers reload action from recovery screen', () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onReload = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(
          <ErrorBoundary onReload={onReload}>
            <ExplodingView />
          </ErrorBoundary>,
        );
      });

      expect(container.querySelector('[role="alert"]')?.textContent).toContain('Something went wrong');
      const button = container.querySelector<HTMLButtonElement>('button');
      expect(button?.textContent).toContain('Reload page');
      act(() => {
        button?.click();
      });
      expect(onReload).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
