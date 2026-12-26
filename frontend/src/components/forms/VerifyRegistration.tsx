import { useState, type FormEvent } from 'react';
import { AlertCircle, BookMarked, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { authApi } from '@/api/authApi';
import { ApiError, formatApiErrorMessage } from '@/utils/errors';
import { evaluatePasswordStrength } from '@/utils/formatting';
import { isValidNewPassword, passwordByteLength, PASSWORD_RULE } from '@/utils/passwordPolicy';

export function VerifyRegistration({ token }: { token: string }) {
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);

  const strength = evaluatePasswordStrength(password);
  const passwordBytes = passwordByteLength(password);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const submittedPassword = String(data.get('password') ?? password);
    if (!isValidNewPassword(submittedPassword)) {
      setError(`Password: ${PASSWORD_RULE}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { status } = await authApi.verify(
        token,
        String(data.get('fullName')),
        submittedPassword,
      );
      setPassword('');
      setShowPassword(false);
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
    <main className="auth-action-shell">
      <section className="auth-action-card" aria-labelledby="verify-heading">
        <div className="auth-action-brand">
          <BookMarked size={18} aria-hidden="true" />
          <span>Athenaeum Library</span>
        </div>

        <h1 id="verify-heading" className="auth-action-title">
          Verify your membership
        </h1>

        {message ? (
          <div className="form-stack">
            <div className="alert alert-success" role="status">
              <CheckCircle2 size={18} aria-hidden="true" className="alert-icon" />
              <span>{message}</span>
            </div>
            <div className="auth-action-footer">
              <a className="btn btn-primary" href="?auth=login#bookshelf">
                Member sign-in
              </a>
            </div>
          </div>
        ) : expired ? (
          <div className="form-stack">
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
              <span>
                This link has expired or has already been used. Request a new verification link below.
              </span>
            </div>
            <div className="auth-action-footer">
              <a className="btn btn-primary" href="?auth=register#bookshelf">
                Request a new verification link
              </a>
            </div>
          </div>
        ) : !valid ? (
          <div className="form-stack">
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
              <span>This verification link is invalid.</span>
            </div>
            <div className="auth-action-footer">
              <a className="btn btn-primary" href="?auth=register#bookshelf">
                Request a new verification link
              </a>
            </div>
          </div>
        ) : (
          <form className="form-stack" onSubmit={submit}>
            <p className="auth-action-lead">
              Enter your full name and choose a password to activate your reader account.
            </p>

            {error ? (
              <div className="alert alert-danger" role="alert">
                <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="field">
              <label className="field-label" htmlFor="verify-full-name">
                Full name
              </label>
              <input
                id="verify-full-name"
                className="input-control"
                name="fullName"
                autoComplete="name"
                enterKeyHint="next"
                maxLength={120}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="verify-password">
                Choose a password
              </label>
              <span id="verify-password-hint" className="field-hint">
                {PASSWORD_RULE}
              </span>
              <div className="input-with-action">
                <input
                  id="verify-password"
                  className="input-control"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  enterKeyHint="done"
                  minLength={12}
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  aria-describedby="verify-password-hint"
                />
                <button
                  type="button"
                  className="input-action-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
              <div className="strength-meter" aria-live="polite">
                <div className="strength-bars" aria-hidden="true">
                  {[1, 2, 3, 4].map((segment) => (
                    <span
                      key={segment}
                      className="strength-seg"
                      data-active={strength.score >= segment}
                      data-tone={strength.tone}
                    />
                  ))}
                </div>
                <div className="strength-caption">
                  <span>
                    Strength: <strong>{strength.label}</strong>
                  </span>
                  <span className="mono">{passwordBytes}/72 bytes</span>
                </div>
              </div>
            </div>

            <div className="auth-action-footer">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify email'}
              </button>
              <a className="btn btn-secondary" href="?auth=register#bookshelf">
                Request a new verification link
              </a>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
