import 'temporal-polyfill/global';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { booksApi } from '@/api/booksApi';
import { loansApi } from '@/api/loansApi';
import { CirculationScannerModal } from '@/components/forms/CirculationScannerModal';
import { ToastProvider } from '@/context/ToastContext';
import type { Book, BookCopyResponse, LoanResponse, Member } from '@/types/api';
import { ApiError } from '@/utils/errors';

function setNativeInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function findButton(container: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
    (btn) => btn.textContent?.trim() === text,
  );
}

const sampleBook: Book = {
  id: 1,
  title: 'Designing Data-Intensive Applications',
  author: 'Martin Kleppmann',
  isbn: '9781449373320',
  publicationYear: 2017,
  available: true,
  totalCopies: 2,
  availableCopies: 1,
};

const sampleMember: Member = {
  id: 2,
  fullName: 'Alice Reader',
  email: 'alice@library.local',
  active: true,
};

const sampleCopy: BookCopyResponse = {
  id: 101,
  bookId: 1,
  barcode: 'CPY-0001-01',
  status: 'AVAILABLE',
  shelfLocation: 'A-1',
  conditionNotes: null,
  createdAt: '2026-12-01T10:00:00Z',
};

const activeLoan: LoanResponse = {
  id: 42,
  bookId: 1,
  copyBarcode: 'CPY-0001-02',
  bookTitle: 'Designing Data-Intensive Applications',
  memberId: 2,
  memberName: 'Alice Reader',
  borrowedOn: '2026-12-01',
  dueOn: '2026-12-15',
  returnedOn: null,
  overdue: false,
  renewalCount: 0,
  maxRenewals: 2,
  lastRenewedOn: null,
  hasActiveHold: false,
  renewable: true,
  renewDisabledReason: null,
  heldForMemberName: null,
};

describe('CirculationScannerModal', () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalMediaDevicesDescriptor: PropertyDescriptor | undefined;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  beforeEach(() => {
    originalMediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    if (originalMediaDevicesDescriptor) {
      Object.defineProperty(navigator, 'mediaDevices', originalMediaDevicesDescriptor);
    } else {
      Reflect.deleteProperty(navigator, 'mediaDevices');
    }
    vi.restoreAllMocks();
  });

  it('shows HTTPS/localhost fallback warning when camera API is unavailable and resolves CPY + MEM checkout', async () => {
    const listCopiesSpy = vi.spyOn(booksApi, 'listCopies').mockResolvedValue([sampleCopy]);
    const borrowSpy = vi.spyOn(loansApi, 'borrowBook').mockResolvedValue(activeLoan);
    const onClose = vi.fn();
    const onCompleted = vi.fn();

    await act(async () => {
      root.render(
        <ToastProvider>
          <CirculationScannerModal
            open
            initialMode="checkout"
            books={[sampleBook]}
            members={[sampleMember]}
            activeLoans={[activeLoan]}
            activeHolds={[]}
            onClose={onClose}
            onCompleted={onCompleted}
          />
        </ToastProvider>,
      );
    });

    expect(container.textContent).toContain('Camera scanning requires HTTPS or localhost.');

    const scanInput = container.querySelector<HTMLInputElement>('#circulation-scan-input')!;
    const scanForm = scanInput.closest('form')!;

    await act(async () => {
      setNativeInputValue(scanInput, 'CPY-0001-01');
    });
    await act(async () => {
      scanForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(listCopiesSpy).toHaveBeenCalledWith(1);

    await act(async () => {
      setNativeInputValue(scanInput, 'MEM-0002');
    });
    await act(async () => {
      scanForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const checkoutBtn = findButton(container, 'Complete 14-Day Checkout')!;
    expect(checkoutBtn.disabled).toBe(false);

    await act(async () => {
      checkoutBtn.click();
    });

    expect(borrowSpy).toHaveBeenCalledWith({
      bookId: 1,
      memberId: 2,
      copyId: 101,
    });
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it('displays checkout API conflict inside modal alert without calling onCompleted', async () => {
    vi.spyOn(booksApi, 'listCopies').mockResolvedValue([sampleCopy]);
    vi.spyOn(loansApi, 'borrowBook').mockRejectedValue(
      new ApiError(409, 'Member borrowing limit reached'),
    );
    const onCompleted = vi.fn();

    await act(async () => {
      root.render(
        <ToastProvider>
          <CirculationScannerModal
            open
            initialMode="checkout"
            books={[sampleBook]}
            members={[sampleMember]}
            activeLoans={[]}
            activeHolds={[]}
            onClose={vi.fn()}
            onCompleted={onCompleted}
          />
        </ToastProvider>,
      );
    });

    const scanInput = container.querySelector<HTMLInputElement>('#circulation-scan-input')!;
    const scanForm = scanInput.closest('form')!;

    await act(async () => {
      setNativeInputValue(scanInput, 'CAT-0001');
    });
    await act(async () => {
      scanForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    await act(async () => {
      setNativeInputValue(scanInput, 'alice@library.local');
    });
    await act(async () => {
      scanForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const checkoutBtn = findButton(container, 'Complete 14-Day Checkout')!;
    await act(async () => {
      checkoutBtn.click();
    });

    expect(container.querySelector('[role="status"] [role="alert"]')?.textContent).toContain(
      'Member borrowing limit reached',
    );
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it('handles Quick Return tab unmatched code error and held-for-desk return confirmation', async () => {
    const returnSpy = vi.spyOn(loansApi, 'returnBook').mockResolvedValue({
      ...activeLoan,
      returnedOn: '2026-12-10',
      heldForMemberName: 'Next Reader',
    });
    const onCompleted = vi.fn();

    await act(async () => {
      root.render(
        <ToastProvider>
          <CirculationScannerModal
            open
            initialMode="checkout"
            books={[sampleBook]}
            members={[sampleMember]}
            activeLoans={[activeLoan]}
            activeHolds={[]}
            onClose={vi.fn()}
            onCompleted={onCompleted}
          />
        </ToastProvider>,
      );
    });

    const returnTab = findButton(container, 'Quick Return')!;
    await act(async () => {
      returnTab.click();
    });

    const scanInput = container.querySelector<HTMLInputElement>('#circulation-scan-input')!;
    const scanForm = scanInput.closest('form')!;

    await act(async () => {
      setNativeInputValue(scanInput, 'UNKNOWN-999');
    });
    await act(async () => {
      scanForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain(
      'No active loan matched "UNKNOWN-999". Scan a checked-out book ISBN, CAT-ID, or LOAN-ID.',
    );

    await act(async () => {
      setNativeInputValue(scanInput, 'LOAN-0042');
    });
    await act(async () => {
      scanForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const confirmReturnBtn = findButton(container, 'Confirm Return')!;
    expect(confirmReturnBtn.disabled).toBe(false);

    await act(async () => {
      confirmReturnBtn.click();
    });

    expect(returnSpy).toHaveBeenCalledWith(42);
    expect(onCompleted).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('held at desk for Next Reader');
  });
});
