import { describe, expect, it } from 'vitest';
import { isValidNewPassword, passwordByteLength } from '@/utils/passwordPolicy';

describe('new password policy', () => {
  it('counts UTF-8 bytes at the bcrypt boundary', () => {
    for (const prefix of ['a', 'ក', 'é', '😀']) {
      const prefixBytes = passwordByteLength(prefix);
      for (const bytes of [72, 73]) {
        const password = 'a'.repeat(bytes - prefixBytes) + prefix;
        expect(passwordByteLength(password)).toBe(bytes);
        expect(isValidNewPassword(password)).toBe(bytes === 72);
      }
    }
  });

  it('requires at least 12 characters and a nonblank value', () => {
    expect(isValidNewPassword('a'.repeat(11))).toBe(false);
    expect(isValidNewPassword(' '.repeat(12))).toBe(false);
    expect(isValidNewPassword('a'.repeat(12))).toBe(true);
  });
});
