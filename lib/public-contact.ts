import { isValidFormEmail } from './valid-email';

// Server settings only. Never infer public contact information from a sender.
export function publicContact() {
  const address = process.env.CONTACT_RECIPIENT?.trim();
  const number = process.env.CONTACT_PHONE?.trim();
  const email = isValidFormEmail(address) ? address : undefined;
  const phone =
    number && /^\+?[\p{Nd} ()-]+$/u.test(number) && /\p{Nd}/u.test(number)
      ? number
      : undefined;
  return { email, phone };
}

export function contactPoint() {
  const { email, phone } = publicContact();
  if (!email && !phone) return undefined;
  return {
    '@type': 'ContactPoint',
    contactType: 'Customer Service',
    availableLanguage: ['Persian', 'English'],
    email,
    telephone: phone,
  };
}
