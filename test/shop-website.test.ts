import assert from 'node:assert/strict';
import { shopWebsiteUrl } from '../lib/shop-website';

assert.equal(
  shopWebsiteUrl('HTTPS://example.com/shop'),
  'https://example.com/shop'
);
assert.equal(shopWebsiteUrl('  http://example.com  '), 'http://example.com/');
for (const website of [
  null,
  '',
  'example.com',
  '//example.com',
  'https:example.com',
  'https:///example.com',
  'https://',
  'httpx://example.com',
  'https://bad host',
  'https://user:password@example.com',
  'https://example.com\\shop',
  'https://exam\nple.com',
  'javascript:alert(1)',
]) {
  assert.equal(shopWebsiteUrl(website), null, String(website));
}
