import { useState, type FormEvent } from 'react';
import { authApi } from '@/api/authApi';
import { ApiError, formatApiErrorMessage } from '@/utils/errors';
import { isValidNewPassword, PASSWORD_RULE } from '@/utils/passwordPolicy';

export function VerifyRegistration({ token }: { token: string }) {
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password'));
    if (!isValidNewPassword(password)) {
      setError(`Password: ${PASSWORD_RULE}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { status } = await authApi.verify(
        token,
        String(data.get('fullName')),
        password,
      );
      setMessage(
        status === 'STAFF_APPROVAL'
          ? 'Email verified. Bring your membership details and identification to the circulation desk within seven days. Staff will confirm when you can sign in.'
          : status === 'ACTIVE'
            ? 'Your account is active. Sign in with your new password.'
            : 'You already have an account. Sign in with your existing password.',
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) setExpired(true);
      else setError(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      className="page-content"
      style={{ maxWidth: 520, margin: '3rem auto' }}
    >
      <h1>Verify your membership</h1>
      {message ? (
        <p role="status">{message}</p>
      ) : expired ? (
        <p role="alert">
          This link has expired or has already been used. Request a new
          verification link below.
        </p>
      ) : !valid ? (
        <p role="alert">This verification link is invalid.</p>
      ) : (
        <form className="form-stack" onSubmit={submit}>
          <label>
            Full name
            <input
              className="input-control"
              name="fullName"
              autoComplete="name"
              maxLength={120}
              required
            />
          </label>
          <label>
            Choose a password
            <input
              className="input-control"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
            />
          </label>
          <span>{PASSWORD_RULE}</span>
          {error && <p role="alert">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>
            Verify email
          </button>
        </form>
      )}
      <p>
        <a
          href={message ? '?auth=login#bookshelf' : '?auth=register#bookshelf'}
        >
          {message ? 'Member sign-in' : 'Request a new verification link'}
        </a>
      </p>
    </main>
  );
}
