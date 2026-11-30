import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/components.css';
import '@/styles/layout.css';
import App from '@/App';

import { VerifyRegistration } from '@/components/forms/VerifyRegistration';

function takeVerificationToken() {
  if (!window.location.hash.startsWith('#verify=')) return null;
  const token = window.location.hash.slice(8);
  window.history.replaceState(null, '', window.location.pathname);
  return token;
}

const initialToken = takeVerificationToken();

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
  function render(token: string | null) {
    root.render(<StrictMode>{token === null ? <App /> : <VerifyRegistration key={token} token={token} />}</StrictMode>);
  }
  window.addEventListener('hashchange', () => {
    const token = takeVerificationToken();
    if (token !== null) render(token);
  });
  render(takeVerificationToken() ?? initialToken);
});
