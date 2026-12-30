import assert from 'node:assert/strict';
import { parseQuantity } from '../lib/quantity';

for (const input of ['12', '۱۲', '١٢', '۱٢', ' ١۲ ']) {
  assert.equal(parseQuantity(input, 1, 12), 12);
}
assert.equal(parseQuantity('۰۷', 7, 10), 7);
assert.equal(parseQuantity('٠', 0, 10), 0);
assert.equal(
  parseQuantity('۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۱', 1, Number.MAX_SAFE_INTEGER),
  Number.MAX_SAFE_INTEGER
);
for (const input of [
  '',
  ' ',
  '۰',
  '١٣',
  '-٢',
  '+2',
  '۲٫۵',
  '2.5',
  '2e0',
  '۲٬۰۰۰',
  '۱ ۲',
  '۲ items',
  '２',
  '9007199254740992',
]) {
  assert.equal(parseQuantity(input, 1, 12), null, input);
}
assert.equal(parseQuantity('9007199254740992', 1, Infinity), null);
assert.equal(parseQuantity('۱', 2, 12), null);
console.log('Quantity parsing tests passed');
