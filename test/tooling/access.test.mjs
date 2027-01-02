import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { checkAccessInventory } from '../helpers/access-inventory.mjs';
import { accessTable } from '../helpers/access.mjs';

test('every route method, localized page and server action has an access case', () => {
  checkAccessInventory(accessTable());
});

test('retired HTTP handlers stay disconnected in every deployment', () => {
  for (const route of [
    'admin/jobs',
    'admin/seed',
    'diag/translations',
    'fx/update',
    'seller/products/list',
  ]) {
    assert.equal(existsSync('app/api/' + route + '/route.ts'), false, route);
  }
});

test('API handlers keep account identity out of Sentry user context', () => {
  for (const path of readdirSync('app/api', { recursive: true })) {
    if (!path.endsWith('/route.ts')) continue;
    assert.doesNotMatch(
      readFileSync('app/api/' + path, 'utf8'),
      /Sentry\.setUser\s*\(/,
      path
    );
  }
});
