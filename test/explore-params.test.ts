import assert from 'node:assert/strict';
import {
  exploreHref,
  parseExploreParams,
  parseExplorePrice,
  parsePageParam,
} from '../lib/explore-params';

for (const input of [
  '۱٬۲۳۴٬۵۶۷',
  '١٬٢٣٤٬٥٦٧',
  '1,234,567',
  '1 234 567',
  ' ۱,٢٣۴,567 ',
]) {
  assert.equal(parseExplorePrice(input), 1234567, input);
}
assert.equal(parseExplorePrice('۰'), 0);
assert.equal(parseExplorePrice('۲٬۱۴۷٬۴۸۳٬۶۴۷'), 2147483647);
for (const input of [
  '',
  '-5',
  '2.5',
  '+12',
  '1e5',
  '99,00',
  '12,,000',
  '2\n000',
  '2147483648',
]) {
  assert.equal(parseExplorePrice(input), null, input);
}

const filters = parseExploreParams({
  q: ['  bowl ', 'plate'],
  category: ['ceramics', 'textiles'],
  minPrice: ['۰', '500'],
  maxPrice: ['٢٥٠٬٠٠٠', '100000'],
  verified: ['true', 'false'],
  sort: ['price_asc', 'newest'],
  page: ['٣', '2'],
});
assert.deepEqual(filters, {
  q: 'bowl',
  category: 'ceramics',
  minPrice: 0,
  maxPrice: 250000,
  verified: true,
  sort: 'price_asc',
  page: 3,
});
assert.equal(
  exploreHref('fa', filters, { category: undefined }),
  '/fa/explore?q=bowl&minPrice=0&maxPrice=250000&verified=true&sort=price_asc'
);
assert.equal(
  exploreHref('fa', filters, { page: 4 }),
  '/fa/explore?q=bowl&category=ceramics&minPrice=0&maxPrice=250000&verified=true&sort=price_asc&page=4'
);
assert.equal(
  exploreHref('en', { q: 'a & b', page: 1 }),
  '/en/explore?q=a+%26+b'
);

assert.deepEqual(
  parseExploreParams({
    q: '   ',
    category: 'all',
    minPrice: '123x',
    maxPrice: 'NaN',
    sort: 'unknown',
    page: '4.5',
  }),
  {
    q: undefined,
    category: undefined,
    minPrice: undefined,
    maxPrice: undefined,
    verified: false,
    sort: undefined,
    page: 1,
  }
);
assert.equal(
  parseExploreParams({ category: 'missing-category' }).category,
  'missing-category'
);
assert.equal(
  parseExploreParams({ minPrice: 'Infinity', maxPrice: '۱۰۰' }).maxPrice,
  100
);
const inverted = parseExploreParams({ minPrice: '۱۰۰', maxPrice: '۹۹' });
assert.equal(inverted.minPrice, undefined);
assert.equal(inverted.maxPrice, undefined);
for (const page of ['-1', 'NaN', '', '0', '2e2', '2,000', '5junk']) {
  assert.equal(parseExploreParams({ page }).page, 1);
}
assert.equal(
  parseExploreParams({ page: '9'.repeat(400) }).page,
  Number.MAX_SAFE_INTEGER
);

for (const value of [undefined, 'abc', '-1', '1.5', ['2', '3']]) {
  assert.equal(parsePageParam(value), 1, String(value));
}
assert.equal(parsePageParam(' ۲ '), 2);
assert.equal(parsePageParam('٣'), 3);
assert.equal(parsePageParam('9'.repeat(400)), Number.MAX_SAFE_INTEGER);
