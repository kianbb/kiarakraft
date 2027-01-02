import assert from 'node:assert/strict';
import { NextRequest, NextResponse } from 'next/server';
import { validateCSRF } from '../lib/csrf';

import { loadRoute } from './helpers/load-route';
import * as input from '../lib/json-input';
import * as csrf from '../lib/csrf';
import * as zod from 'zod';

async function run() {
  const origin = 'http://127.0.0.1:3101';
  const foreign = 'https://other.invalid';
  for (const [from, ref, ok] of [
    [origin, origin, true],
    [undefined, origin, true],
    [foreign, origin, false],
    [origin, foreign, false],
    [foreign, foreign, false],
    [undefined, undefined, false],
  ] as const) {
    const headers = new Headers({ host: '127.0.0.1:3101' });
    if (from) headers.set('origin', from);
    if (ref) headers.set('referer', ref + '/en');
    assert.equal(
      validateCSRF(new NextRequest(origin, { method: 'POST', headers })),
      ok
    );
  }
  const { getResetUrl } = loadRoute<typeof import('../lib/email')>(
    'lib/email.ts',
    { './email/adapter': {} },
    { env: { PUBLIC_APP_BASE: origin }, globals: { setInterval() {} } }
  );
  for (const locale of ['en', 'fa']) {
    const url = new URL(getResetUrl('synthetic', locale));
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/' + locale + '/reset-password');
    assert.equal(url.search, '?token=synthetic');
  }
  let writes = 0;
  const route = loadRoute<typeof import('../app/api/push/subscribe/route')>(
    'app/api/push/subscribe/route.ts',
    {
      'next/server': { NextResponse },
      '@/lib/json-input': input,
      '@/lib/csrf': csrf,
      zod,
      '@/lib/deployment-policy': { isStagingDeployment: () => false },
      '@/lib/auth': { auth: async () => ({ user: { id: 'buyerB' } }) },
      '@/lib/rateLimit': { withRateLimit: (_: unknown, fn: unknown) => fn },
      '@/lib/prisma': {
        prisma: {
          pushSubscription: {
            upsert: async ({ where }: { where: { userId?: string } }) => {
              // The unique endpoint is already assigned to buyer A.
              if (where.userId && where.userId !== 'buyerA')
                throw { code: 'P2002' };
              writes++;
              return { id: 'buyerA-subscription' };
            },
          },
        },
      },
    },
    { env: { VAPID_PUBLIC_KEY: 'synthetic', VAPID_PRIVATE_KEY: 'synthetic' } }
  );
  const response = await route.POST(
    new NextRequest(origin, {
      method: 'POST',
      headers: { host: '127.0.0.1:3101', origin },
      body: JSON.stringify({
        endpoint: 'https://push.invalid/test',
        keys: { auth: 'test', p256dh: 'test' },
      }),
    })
  );
  assert.equal(writes, 0);
  assert.equal(response.status, 409);
  assert.ok(!(await response.text()).includes('buyerA'));
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
