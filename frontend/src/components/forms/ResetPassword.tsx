import { useState, type FormEvent } from 'react';
import { AlertCircle, BookMarked, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { authApi } from '@/api/authApi';
import { ApiError, formatApiErrorMessage } from '@/utils/errors';
import { evaluatePasswordStrength } from '@/utils/formatting';
import { isValidNewPassword, passwordByteLength, PASSWORD_RULE } from '@/utils/passwordPolicy';

export function ResetPassword({ token }: { token: string }) {
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const strength = evaluatePasswordStrength(password);
  const passwordBytes = passwordByteLength(password);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!isValidNewPassword(password)) {
      setError(`New password: ${PASSWORD_RULE}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await authApi.resetPassword(token, password);
      setPassword('');
      setShowPassword(false);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setExpired(true);
      } else {
        setError(formatApiErrorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-action-shell">
      <section className="auth-action-card" aria-labelledby="reset-password-heading">
        <div className="auth-action-brand">
          <BookMarked size={18} aria-hidden="true" />
          <span>Athenaeum Library</span>
        </div>

        <h1 id="reset-password-heading" className="auth-action-title">
          Choose a new password
        </h1>

        {done ? (
          <div className="form-stack">
            <div className="alert alert-success" role="status">
              <CheckCircle2 size={18} aria-hidden="true" className="alert-icon" />
              <span>Your password has been updated. Sign in with your new password.</span>
            </div>
            <div className="auth-action-footer">
              <a className="btn btn-primary" href="?auth=login#bookshelf">
                Sign in to Athenaeum
              </a>
            </div>
          </div>
        ) : expired ? (
          <div className="form-stack">
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
              <span>
                This password reset link has expired or has already been used. Request a new reset link below.
              </span>
            </div>
            <div className="auth-action-footer">
              <a className="btn btn-primary" href="?auth=forgot#bookshelf">
                Request a new reset link
              </a>
              <a className="btn btn-secondary" href="?auth=login#bookshelf">
                Back to sign in
              </a>
            </div>
          </div>
        ) : !valid ? (
          <div className="form-stack">
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
              <span>This password reset link is invalid.</span>
            </div>
            <div className="auth-action-footer">
              <a className="btn btn-primary" href="?auth=forgot#bookshelf">
                Request a new reset link
              </a>
              <a className="btn btn-secondary" href="?auth=login#bookshelf">
                Back to sign in
              </a>
            </div>
          </div>
        ) : (
          <form className="form-stack" onSubmit={submit} noValidate>
            <p className="auth-action-lead">
              Set a fresh password for your account. All existing sessions will be signed out once saved.
            </p>

            {error ? (
              <div className="alert alert-danger" role="alert">
                <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="field">
              <label className="field-label" htmlFor="reset-new-password">
                New password
              </label>
              <span id="reset-new-password-hint" className="field-hint">
                {PASSWORD_RULE}
              </span>
              <div className="input-with-action">
                <input
                  id="reset-new-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className="input-control"
                  autoComplete="new-password"
                  enterKeyHint="done"
                  minLength={12}
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  aria-describedby="reset-new-password-hint"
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
                {busy ? 'Updating password…' : 'Update password'}
              </button>
              <a className="btn btn-secondary" href="?auth=login#bookshelf">
                Back to sign in
              </a>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
