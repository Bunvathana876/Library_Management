import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttpClient } from '@/api/httpClient';
import { MembershipClaims } from '@/components/forms/MembershipClaims';

describe('MembershipClaims', () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeAll(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    configureHttpClient({ getToken: () => 'staff-token', onUnauthorized: vi.fn() });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    configureHttpClient({ getToken: () => null, onUnauthorized: vi.fn() });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads pending claims when expanded and displays empty state when none exist', async () => {
    fetchMock.mockResolvedValueOnce(Response.json([]));

    await act(async () => {
      root.render(<MembershipClaims />);
    });

    await act(async () => {
      container.querySelector('details')!.open = true;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/membership-claims',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: 'Bearer staff-token' }),
      }),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe('No claims await review.');
  });

  it('requires identity confirmation checkbox before approving and removes approved claim', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json([
          {
            id: 'claim-1',
            memberId: 14,
            applicantName: 'Sokha Reader',
            email: 'sokha@example.test',
          },
        ]),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await act(async () => {
      root.render(<MembershipClaims />);
    });

    await act(async () => {
      container.querySelector('details')!.open = true;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.textContent).toContain('Sokha Reader');
    expect(container.textContent).toContain('sokha@example.test · Member 14');

    const approveBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Approve membership',
    )!;
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(approveBtn.disabled).toBe(true);

    await act(async () => {
      checkbox.click();
    });
    expect(approveBtn.disabled).toBe(false);

    await act(async () => {
      approveBtn.click();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/membership-claims/claim-1/approve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ identityChecked: true }),
      }),
    );
    expect(container.textContent).not.toContain('Sokha Reader');
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Membership activated. The reader can sign in.',
    );
  });

  it('surfaces API failure message in status region', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ detail: 'Claim review service unavailable' }, { status: 503 }),
    );

    await act(async () => {
      root.render(<MembershipClaims />);
    });

    const refreshBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Refresh requests',
    )!;
    await act(async () => {
      refreshBtn.click();
    });

    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Claim review service unavailable',
    );
  });

  it('rejects a claim after confirmation without requiring identity approval', async () => {
    fetchMock.mockResolvedValueOnce(Response.json([{ id: 'claim-2', memberId: 22,
      applicantName: 'Unmatched Reader', email: 'reader@example.test' }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await act(async () => root.render(<MembershipClaims />));
    await act(async () => {
      container.querySelector('details')!.open = true;
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    const reject = [...container.querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Reject request')!;
    await act(async () => reject.click());
    const approveDialog = container.querySelector('dialog[open]')!;
    const confirm = [...approveDialog.querySelectorAll('button')].find(
      button => button.textContent?.trim() === 'Reject request')!;
    await act(async () => confirm.click());
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/membership-claims/claim-2/reject',
      expect.objectContaining({ method: 'POST' }));
    expect(container.textContent).not.toContain('Unmatched Reader');
  });
});
