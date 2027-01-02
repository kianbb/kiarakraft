import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cartLoginHref } from '../lib/cart-login';

test('add-to-cart login preserves the locale and returns to the product', () => {
  const origin = 'https://market.example.invalid';
  for (const locale of ['en', 'fa']) {
    const login = new URL(cartLoginHref(locale, 'کاسه-سفالی'), origin);
    assert.equal(login.pathname, `/${locale}/auth/login`);

    assert.equal(login.searchParams.get('reason'), 'cart');
    const callback = login.searchParams.get('callbackUrl');
    assert.ok(callback);
    assert.equal(decodeURIComponent(callback), `/${locale}/product/کاسه-سفالی`);
  }
});
