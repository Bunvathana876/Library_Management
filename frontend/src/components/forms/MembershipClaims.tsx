import { useState } from 'react';
import { apiRequest } from '@/api/httpClient';
import { formatApiErrorMessage } from '@/utils/errors';
import { useConfirmation } from '@/hooks/useConfirmation';

type Claim = {
  id: string;
  memberId: number;
  applicantName: string;
  email: string;
};

export function MembershipClaims() {
  const { confirm, confirmationDialog } = useConfirmation();
  const [claims, setClaims] = useState<Claim[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState('');
  async function refresh() {
    setBusy(true);
    setMessage('');
    setConfirmed('');
    try {
      const rows = await apiRequest<Claim[]>('/api/membership-claims');
      setClaims(rows);
      if (!rows.length) setMessage('No claims await review.');
    } catch (err) {
      setClaims([]);
      setMessage(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function approve(claim: Claim) {
    setBusy(true);
    try {
      await apiRequest('/api/membership-claims/' + claim.id + '/approve', {
        method: 'POST',
        body: { identityChecked: true },
      });
      setClaims((current) => current.filter((item) => item.id !== claim.id));
      setConfirmed('');
      setMessage('Membership activated. The reader can sign in.');
    } catch (err) {
      setMessage(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function reject(claim: Claim) {
    if (!await confirm({ title: 'Reject membership request?',
      message: `${claim.applicantName} will need to request verification again.`,
      confirmLabel: 'Reject request', variant: 'danger' })) return;
    setBusy(true);
    try {
      await apiRequest(`/api/membership-claims/${claim.id}/reject`, { method: 'POST' });
      setClaims((current) => current.filter((item) => item.id !== claim.id));
      setConfirmed('');
      setMessage('Membership request rejected.');
    } catch (err) {
      setMessage(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (<>
    <details className="lookup-disclosure membership-claims"
      onToggle={(event) => {
        if (event.currentTarget.open) void refresh();
      }}
    >
      <summary>Membership activation requests</summary>
      <p>
        Compare the applicant’s identification and membership card or
        independent desk records with the listed member ID.
      </p>
      <button className="btn btn-secondary" disabled={busy} onClick={refresh}>
        Refresh requests
      </button>
      <p role="status">{message}</p>
      {claims.map((claim) => (
        <section className="form-stack" key={claim.id}>
          <h3>{claim.applicantName}</h3>
          <p>
            {claim.email} · Member {claim.memberId}
          </p>
          <label>
            <input
              type="checkbox"
              checked={confirmed === claim.id}
              onChange={(e) => setConfirmed(e.target.checked ? claim.id : '')}
            />{' '}
            I checked this reader’s identity against member {claim.memberId}.
          </label>
          <div className="row-actions">
            <button
              className="btn btn-primary"
              disabled={busy || confirmed !== claim.id}
              onClick={() => approve(claim)}
            >
              Approve membership
            </button>
            <button className="btn btn-soft-danger" disabled={busy} onClick={() => reject(claim)}>
              Reject request
            </button>
          </div>
        </section>
      ))}
    </details>
    {confirmationDialog}
  </>);
}
