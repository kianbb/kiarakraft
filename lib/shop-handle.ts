import { randomInt } from 'node:crypto';

export function shopHandle(name: string, retry = false) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 30)
    .replace(/-$/, '');
  if (slug.length >= 3 && !retry) return slug;

  const prefix =
    slug.length >= 3 ? slug.slice(0, 21).replace(/-$/, '') : 'shop';
  const suffix = Array.from({ length: 8 }, () =>
    randomInt(36).toString(36)
  ).join('');
  return `${prefix}-${suffix}`;
}
