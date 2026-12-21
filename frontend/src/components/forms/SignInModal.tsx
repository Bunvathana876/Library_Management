import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { ErrorSummary, type SummaryErrorItem } from '@/components/ui/ErrorSummary';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { useAuth, type AuthMode } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { formatApiErrorMessage } from '@/utils/errors';
import { installFormValidationAria } from '@/utils/formValidation';
import { authApi } from '@/api/authApi';
import type { AuthUser } from '@/types/api';

interface SignInModalProps {
  open: boolean;
  onClose: () => void;
  initialMode?: AuthMode;
  onAuthenticated?: (user: AuthUser) => void;
  borrowTitle?: string;
}

export function SignInModal({ open, onClose, initialMode = 'login', onAuthenticated, borrowTitle }: SignInModalProps) {
  const { login } = useAuth();
  const { notify } = useToast();
  const formRef = useRef<HTMLFormElement>(null);

  const [mode, setMode] = useState<AuthMode>('login');
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryErrors, setSummaryErrors] = useState<SummaryErrorItem[]>([]);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setSent(false);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open || !formRef.current) return;
    setErrorMsg(null);
    setSummaryErrors([]);
    return installFormValidationAria(formRef.current);
  }, [open, mode]);

  const handleClose = () => {
    setPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    setSummaryErrors([]);
    onClose();
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setSent(false);
    setPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    setSummaryErrors([]);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const collected: SummaryErrorItem[] = [];
      const emailEl = form.elements.namedItem('email') as HTMLInputElement | null;
      const passEl = form.elements.namedItem('password') as HTMLInputElement | null;
      if (emailEl && !emailEl.validity.valid) {
        collected.push({
          fieldId: 'signin-email',
          label: 'Email address',
          message: 'Enter a valid email address.',
        });
      }
      if (passEl && !passEl.validity.valid) {
        collected.push({
          fieldId: 'signin-password',
          label: 'Password',
          message: 'Password is required.',
        });
      }
      setSummaryErrors(collected);
      return;
    }

    setSummaryErrors([]);
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (mode === 'forgot') {
        await authApi.forgotPassword(email.trim());
        setSent(true);
        return;
      }
      if (mode === 'register') {
        if (sent) await authApi.resend(email.trim());
        else await authApi.register({ email: email.trim() });
        setSent(true);
        return;
      }
      const me = await login(email, password);
      setPassword('');
      setShowPassword(false);
      notify({
        variant: 'success',
        title: 'Signed in',
        message: `Signed in as ${me.email}.`,
      });
      onAuthenticated?.(me);
    } catch (err) {
      setErrorMsg(formatApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const modalTitle =
    mode === 'forgot'
      ? 'Reset your password'
      : mode === 'register'
        ? 'Create a library account'
        : 'Sign in to Athenaeum';

  const modalSubtitle =
    mode === 'forgot'
      ? 'Enter your email address to receive a password reset link if an active account matches.'
      : borrowTitle
        ? `Sign in or create an account to borrow “${borrowTitle}”. You will confirm your loan next.`
        : mode === 'login'
          ? 'Access your loans, reservations, and library account'
          : 'Create a free borrower account to check out books and place holds';

  const submitLabel = submitting
    ? mode === 'forgot'
      ? 'Sending reset link…'
      : mode === 'register'
        ? 'Requesting link…'
        : 'Signing In…'
    : mode === 'forgot'
      ? sent
        ? 'Resend reset link'
        : 'Send reset link'
      : mode === 'register'
        ? sent
          ? 'Resend verification email'
          : 'Send verification email'
        : 'Sign In';

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      title={modalTitle}
      subtitle={modalSubtitle}
      size="sm"
    >
      <form ref={formRef} className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="modal-body form-stack">
          {mode !== 'forgot' ? (
            <div className="auth-mode-toggle" role="group" aria-label="Authentication mode">
              <button
                type="button"
                className="auth-mode-btn"
                aria-pressed={mode === 'login'}
                disabled={submitting}
                onClick={() => switchMode('login')}
              >
                <span>Sign In</span>
              </button>
              <button
                type="button"
                className="auth-mode-btn"
                aria-pressed={mode === 'register'}
                disabled={submitting}
                onClick={() => switchMode('register')}
              >
                <span>Create Account</span>
              </button>
            </div>
          ) : null}

          <ErrorSummary errors={summaryErrors} />

          {errorMsg ? (
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {sent && mode === 'register' ? (
            <p role="status">
              Check your email for a verification link. You’ll choose your password after opening it. You can request a replacement after one minute.
            </p>
          ) : null}

          {sent && mode === 'forgot' ? (
            <div className="alert alert-success" role="status">
              <span>
                If an active account matches that email, we sent a password reset link. Open it within 30 minutes to choose a new password. You can request another link after one minute.
              </span>
            </div>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="signin-email">
              Email address
            </label>
            <input
              id="signin-email"
              name="email"
              type="email"
              className="input-control"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint={mode === 'login' ? 'next' : 'done'}
              required
              autoFocus={mode !== 'register'}
              data-dialog-autofocus={mode !== 'register' || undefined}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setSent(false);
              }}
              data-error="signin-email-error"
              placeholder="you@example.com"
            />
            <div id="signin-email-error" className="field-error">
              <AlertCircle size={14} aria-hidden="true" />
              <span>Enter a valid email address.</span>
            </div>
          </div>

          {mode === 'login' ? (
            <div className="field">
              <div className="field-label-row">
                <label className="field-label" htmlFor="signin-password">
                  Password
                </label>
                <button
                  type="button"
                  className="btn-inline-link"
                  disabled={submitting}
                  onClick={() => switchMode('forgot')}
                >
                  Forgot password?
                </button>
              </div>
              <div className="input-with-action">
                <input
                  id="signin-password"
                  name="password"
                  className="input-control"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  className="input-action-btn"
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          {mode === 'forgot' ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => switchMode('login')}
              disabled={submitting}
            >
              Back to sign in
            </button>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={submitting}>
              Cancel
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitLabel}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
