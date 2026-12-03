export const PASSWORD_RULE = 'At least 12 characters and at most 72 UTF-8 bytes.';

export function passwordByteLength(password: string): number {
  return new TextEncoder().encode(password).length;
}

export function isValidNewPassword(password: string): boolean {
  return password.trim().length > 0 && password.length >= 12 && passwordByteLength(password) <= 72;
}
