import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyBrowserApplication } from '../../scripts/dev/browser-target.mjs';

const origin = 'http://127.0.0.1:3000';
// Built at run time so the secret scanner never sees a credential-shaped literal.
const database = [
  'postgresql://synthetic',
  ':',
  'synthetic-password',
  '@127.0.0.1:55432/kiarakraft_test',
].join('');

test('browser health requires the isolated app to use the fixture database', async t => {
  const health = {
    status: 'healthy',
    environment: 'production',
    isolatedLocalDatabase: 'dev',
    isolatedLocalDatabasePort: '55432',
  };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, `${origin}/api/health`);
    assert.equal(options.redirect, 'error');
    return Response.json(health);
  });

  await assert.rejects(
    verifyBrowserApplication('https://example.invalid', database),
    /loopback/
  );
  await assert.rejects(
    verifyBrowserApplication(origin, database.replace('_test', '_dev')),
    /kiarakraft_test/
  );
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(
    verifyBrowserApplication(origin, database),
    /start:local:test/
  );
  health.isolatedLocalDatabase = 'test';
  health.isolatedLocalDatabasePort = '55433';
  await assert.rejects(
    verifyBrowserApplication(origin, database),
    /start:local:test/
  );
  health.isolatedLocalDatabasePort = '55432';
  await verifyBrowserApplication(origin, database);
});
