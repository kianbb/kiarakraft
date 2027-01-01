import assert from 'node:assert/strict';
import { shopPicture } from '../lib/shop-picture';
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

const local = '/categories/woodwork.webp';
const host = 'https://res.cloudinary.com';
const legacy = host + '/studio/image/upload/v42/older/folder/shop.jpg';
process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'studio';
assert.equal(shopPicture(local), local);
assert.equal(shopPicture(legacy), legacy);
const direct = host + '/studio/image/upload/banner.png';
assert.equal(shopPicture(direct), direct);
for (const src of [
  legacy.replace('/studio/', '/studio-other/'),
  legacy.replace('cloudinary.com', 'cloudinary.com.example.org'),
  legacy.replace('https://', 'https://someone@'),
  legacy.replace('image/upload', 'raw/upload'),
  legacy.replace('v42/', 'other/%2e%2e/'),
  legacy + '?version=1',
  legacy.replace('/v42/', '/w_100/v42/'),
  host + '/studio/image/fetch/https://example.org/image.jpg',
  host + '/studio/image/upload/https%3A%2F%2Fexample.org%2Fimage.jpg',
  host + '/studio/image/upload/l_fetch:aHR0cHM6Ly9leGFtcGxlLm9yZw/shop.jpg',
]) {
  assert.equal(shopPicture(src), null, src);
}
delete process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
assert.equal(shopPicture(legacy), null);
assert.equal(shopPicture(local), local);
