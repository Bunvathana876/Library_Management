import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import themeInitScript from '../../../public/theme-init.js?raw';

function runThemeInit() {
  new Function(themeInitScript)();
}

describe('public/theme-init.js', () => {
  let meta: HTMLMetaElement;

  beforeEach(() => {
    localStorage.clear();
    document.head.innerHTML = '';
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    meta.content = 'light';
    document.head.appendChild(meta);
  });

  afterEach(() => {
    localStorage.clear();
    document.head.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('applies saved dark color-scheme from localStorage to meta tag', () => {
    localStorage.setItem('color-scheme', 'dark');

    runThemeInit();

    expect(meta.content).toBe('dark');
  });

  it('applies saved light color-scheme over an initially dark meta tag', () => {
    meta.content = 'dark';
    localStorage.setItem('color-scheme', 'light');

    runThemeInit();

    expect(meta.content).toBe('light');
  });

  it('ignores unsupported or missing color-scheme values without modifying meta tag', () => {
    runThemeInit();
    expect(meta.content).toBe('light');

    localStorage.setItem('color-scheme', 'sepia');
    runThemeInit();
    expect(meta.content).toBe('light');
  });

  it('silently ignores storage errors when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked by privacy settings', 'SecurityError');
    });

    expect(() => runThemeInit()).not.toThrow();
    expect(meta.content).toBe('light');
  });
});
