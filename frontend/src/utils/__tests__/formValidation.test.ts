import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFormValidationAria, linkFieldError } from '@/utils/formValidation';

describe('formValidation utilities', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.stubGlobal('CSS', { supports: () => false });
  });

  afterEach(() => {
    container.remove();
    vi.unstubAllGlobals();
  });

  it('links and unlinks field error IDs while preserving existing aria-describedby hints', () => {
    const input = document.createElement('input');
    input.setAttribute('aria-describedby', 'email-hint');
    input.dataset.error = 'email-error';

    linkFieldError(input, true);
    expect(input.getAttribute('aria-describedby')).toBe('email-hint email-error');

    // Calling again does not duplicate the error ID
    linkFieldError(input, true);
    expect(input.getAttribute('aria-describedby')).toBe('email-hint email-error');

    linkFieldError(input, false);
    expect(input.getAttribute('aria-describedby')).toBe('email-hint');

    // Removes aria-describedby completely when no other IDs remain
    const plain = document.createElement('input');
    plain.dataset.error = 'plain-error';
    linkFieldError(plain, true);
    expect(plain.getAttribute('aria-describedby')).toBe('plain-error');
    linkFieldError(plain, false);
    expect(plain.hasAttribute('aria-describedby')).toBe(false);
  });

  it('tracks validity ARIA attributes on interaction, blur, invalid, reset, and cleanup', async () => {
    container.innerHTML = `
      <form>
        <input id="email" type="email" required aria-describedby="email-hint" data-error="email-error" />
        <span id="email-hint">Hint</span>
        <div id="email-error">Invalid</div>
      </form>
    `;
    const form = container.querySelector('form')!;
    const input = container.querySelector<HTMLInputElement>('#email')!;

    const cleanup = installFormValidationAria(form);
    expect(input.getAttribute('aria-invalid')).toBe('false');

    // Blur without prior interaction keeps field neutral
    input.dispatchEvent(new FocusEvent('blur'));
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.classList.contains('user-invalid-fallback')).toBe(false);

    // Input invalid text then blur marks invalid and links error
    input.value = 'not-an-email';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('blur'));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.classList.contains('user-invalid-fallback')).toBe(true);
    expect(input.getAttribute('aria-describedby')).toBe('email-hint email-error');

    // Input valid text after blur updates to valid and removes error link
    input.value = 'reader@example.test';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.classList.contains('user-valid-fallback')).toBe(true);
    expect(input.getAttribute('aria-describedby')).toBe('email-hint');

    // Invalid event flags invalid immediately
    input.value = '';
    input.dispatchEvent(new Event('invalid'));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.classList.contains('user-invalid-fallback')).toBe(true);

    // Form reset restores neutral state after macrotask
    form.reset();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.classList.contains('user-invalid-fallback')).toBe(false);
    expect(input.classList.contains('user-valid-fallback')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe('email-hint');

    // Cleanup detaches listeners
    cleanup();
    input.dispatchEvent(new Event('invalid'));
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });
});
