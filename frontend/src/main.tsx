import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/inter';
import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/components.css';
import '@/styles/layout.css';
import App from '@/App';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

import { ResetPassword } from '@/components/forms/ResetPassword';
import { VerifyRegistration } from '@/components/forms/VerifyRegistration';

type AuthHashAction =
  | { kind: 'verify'; token: string }
  | { kind: 'reset'; token: string };

function takeAuthHashAction(): AuthHashAction | null {
  const { hash } = window.location;
  if (hash.startsWith('#verify=')) {
    const token = hash.slice(8);
    window.history.replaceState(null, '', window.location.pathname);
    return { kind: 'verify', token };
  }
  if (hash.startsWith('#reset=')) {
    const token = hash.slice(7);
    window.history.replaceState(null, '', window.location.pathname);
    return { kind: 'reset', token };
  }
  return null;
}

const initialAction = takeAuthHashAction();

async function loadPolyfills() {
  if (typeof Temporal === 'undefined') {
    await import('temporal-polyfill/global');
  }
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    await import('@oddbird/popover-polyfill');
  }
}

loadPolyfills().finally(() => {
  const root = createRoot(document.getElementById('root')!);
  function render(action: AuthHashAction | null) {
    root.render(
      <StrictMode>
        <ErrorBoundary>
          {action === null ? (
            <App />
          ) : action.kind === 'verify' ? (
            <VerifyRegistration key={action.token} token={action.token} />
          ) : (
            <ResetPassword key={action.token} token={action.token} />
          )}
        </ErrorBoundary>
      </StrictMode>,
    );
  }
  window.addEventListener('hashchange', () => {
    const action = takeAuthHashAction();
    if (action !== null) render(action);
  });
  render(takeAuthHashAction() ?? initialAction);
});
