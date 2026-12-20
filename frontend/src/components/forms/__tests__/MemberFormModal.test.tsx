import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { membersApi } from '@/api/membersApi';
import { MemberFormModal } from '@/components/forms/MemberFormModal';
import type { Member } from '@/types/api';
import { ApiError } from '@/utils/errors';

const mockNotify = vi.fn();

vi.mock('@/context/ToastContext', () => ({
  useToast: () => ({ notify: mockNotify }),
}));

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('MemberFormModal', () => {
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

  it('validates empty fields client-side and registers a trimmed member with null blank optionals', async () => {
    const savedMember: Member = {
      id: 15,
      fullName: 'Sokha Dara',
      email: 'sokha@example.test',
      active: true,
    };
    const registerSpy = vi.spyOn(membersApi, 'registerMember').mockResolvedValue(savedMember);
    const onClose = vi.fn();
    const onSaved = vi.fn();

    await act(async () => {
      root.render(<MemberFormModal open onClose={onClose} onSaved={onSaved} />);
    });

    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(registerSpy).not.toHaveBeenCalled();
    expect(container.querySelector('.error-summary')?.textContent).toContain('Full name');
    expect(container.querySelector('.error-summary')?.textContent).toContain('Email address');

    await act(async () => {
      setNativeInputValue(container.querySelector('#member-fullname')!, '  Sokha Dara  ');
      setNativeInputValue(container.querySelector('#member-email')!, '  sokha@example.test  ');
      setNativeInputValue(container.querySelector('#member-phone')!, '   ');
      setNativeInputValue(container.querySelector('#member-notes')!, '   ');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(registerSpy).toHaveBeenCalledExactlyOnceWith({
      fullName: 'Sokha Dara',
      email: 'sokha@example.test',
      phone: null,
      notes: null,
    });
    expect(onSaved).toHaveBeenCalledWith(savedMember);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'success', title: 'Member registered' }),
    );
  });

  it('pre-fills and updates an existing member and surfaces server field errors without closing', async () => {
    const existing: Member = {
      id: 22,
      fullName: 'Dara Sok',
      email: 'dara@example.test',
      phone: '+855 12 345 678',
      notes: 'Student ID checked',
      active: true,
    };
    const updated: Member = { ...existing, fullName: 'Dara Sok Updated', notes: 'Renewed ID' };
    const updateSpy = vi
      .spyOn(membersApi, 'updateMember')
      .mockRejectedValueOnce(
        new ApiError(409, 'Email conflict', { email: 'Another member uses this email' }),
      )
      .mockResolvedValueOnce(updated);
    const onClose = vi.fn();
    const onSaved = vi.fn();

    await act(async () => {
      root.render(
        <MemberFormModal open editingMember={existing} onClose={onClose} onSaved={onSaved} />,
      );
    });

    const nameInput = container.querySelector<HTMLInputElement>('#member-fullname')!;
    const notesInput = container.querySelector<HTMLTextAreaElement>('#member-notes')!;
    expect(nameInput.value).toBe('Dara Sok');
    expect(container.querySelector<HTMLInputElement>('#member-email')!.value).toBe('dara@example.test');

    const form = container.querySelector('form')!;
    await act(async () => {
      setNativeInputValue(nameInput, 'Dara Sok Updated');
      setNativeInputValue(notesInput, '  Renewed ID  ');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Email conflict');
    expect(container.querySelector('#member-email-error')?.getAttribute('data-visible')).toBe('true');
    expect(container.querySelector('#member-email-error')?.textContent).toBe(
      'Another member uses this email',
    );

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(updateSpy).toHaveBeenLastCalledWith(22, {
      fullName: 'Dara Sok Updated',
      email: 'dara@example.test',
      phone: '+855 12 345 678',
      notes: 'Renewed ID',
    });
    expect(onSaved).toHaveBeenCalledWith(updated);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
