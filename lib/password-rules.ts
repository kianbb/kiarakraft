export function withinBcryptLimit(password: string) {
  return new TextEncoder().encode(password).length <= 72;
}

// Keep the browser's hints and the API's English errors in the same order.
export const passwordRules = [
  {
    key: 'passwordMin8',
    passes: (value: string) => value.length >= 8,
    error: 'Password must be at least 8 characters long',
  },
  {
    key: 'passwordBytes',
    passes: withinBcryptLimit,
    error: 'Password must not exceed 72 UTF-8 bytes',
  },
  {
    key: 'passwordLowercase',
    passes: (value: string) => /[a-z]/.test(value),
    error: 'Password must contain at least one lowercase letter',
  },
  {
    key: 'passwordUppercase',
    passes: (value: string) => /[A-Z]/.test(value),
    error: 'Password must contain at least one uppercase letter',
  },
  {
    key: 'passwordNumber',
    passes: (value: string) => /[0-9]/.test(value),
    error: 'Password must contain at least one number',
  },
  {
    key: 'passwordNoCommon',
    passes: (value: string) =>
      !/(.)\1{3,}/.test(value) &&
      !/123456|654321|qwerty|password|admin/i.test(value),
    error: 'Password contains common patterns that are not secure',
  },
] as const;

export function failedPasswordRules(value: string) {
  return passwordRules.filter(rule => !rule.passes(value));
}
