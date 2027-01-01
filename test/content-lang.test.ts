import assert from 'node:assert/strict';
import { contentLang } from '../lib/persian-text';

assert.equal(contentLang('بسیار زیبا', 'en'), 'fa');
assert.equal(contentLang('بسیار زیبا', 'fa'), undefined);
assert.equal(contentLang('Very beautiful', 'fa'), 'en');
assert.equal(contentLang('Very beautiful', 'en'), undefined);
assert.equal(contentLang('5/5 👍', 'fa'), undefined);

console.log('Content language tests passed');
