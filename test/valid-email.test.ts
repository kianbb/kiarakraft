import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { emailPattern, isValidFormEmail } from '../lib/valid-email';

test('browser and contact API accept the same emails as the original schema', () => {
  assert.deepEqual(emailPattern, z.regexes.email);
  const original = z.string().trim().max(254).email();
  const longest = 'a'.repeat(242) + '@example.com';
  assert.equal(longest.length, 254);
  for (const [input, expected] of [
    ['  Buyer+label@Example.com\t', true],
    ['a.b@example.co.uk', true],
    [longest, true],
    [' ' + longest + ' ', true],
    ['a' + longest, false],
    ['a..b@example.com', false],
    ['a@example..com', false],
    ['خریدار@example.com', false],
    ['buyer@مثال.com', false],
    ['a @example.com', false],
    ['buyer@localhost', false],
    ['', false],
    [null, false],
  ] as const) {
    assert.equal(original.safeParse(input).success, expected, String(input));
    assert.equal(isValidFormEmail(input), expected, String(input));
  }
});
