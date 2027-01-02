// Zod 4.6.7's default email pattern. Importing even regexes.email bundles
// unrelated Zod utilities. The parity test checks this on upgrades.
export const emailPattern =
  /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

export function isValidFormEmail(input: unknown): boolean {
  if (typeof input !== 'string') return false;
  const email = input.trim();
  return email.length <= 254 && emailPattern.test(email);
}
