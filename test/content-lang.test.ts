import assert from 'node:assert/strict';
import { contentLang, factLang } from '../lib/persian-text';

assert.equal(contentLang('بسیار زیبا', 'en'), 'fa');
assert.equal(contentLang('بسیار زیبا', 'fa'), undefined);
assert.equal(contentLang('Very beautiful', 'fa'), 'en');
assert.equal(contentLang('Very beautiful', 'en'), undefined);
assert.equal(contentLang('5/5 👍', 'fa'), undefined);

console.log('Content language tests passed');

const mixed = 'عرض 20 cm / 8 in';
assert.equal(factLang(mixed, 'fa'), undefined);
assert.equal(factLang(mixed, 'en'), 'fa');
assert.equal(factLang('20 cm', 'fa'), 'en');
assert.equal(factLang('20 cm', 'en'), undefined);
assert.equal(factLang('20 × 30', 'fa'), undefined);
