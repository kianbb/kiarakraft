import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import * as rateWindow from '../lib/rate-limit-window';
import { loadRoute } from './helpers/load-route';

async function run() {
  const id = 'cart-limit-' + randomUUID();
  const where = { identifier: `user:${id}:/api/cart:change` };
  const max = 60;
  let errors = 0;
  // Exercise the application limiter with real PostgreSQL, a synthetic session
  // and no recurring cleanup timers that could remove the expired fixture.
  const { cartChangeRateLimit } = loadRoute<typeof import('../lib/rateLimit')>(
    'lib/rateLimit.ts',
    {
      './prisma': { prisma },
      './rate-limit-window': rateWindow,
      '@/lib/auth': { auth: async () => ({ user: { id } }) },
    },
    {
      globals: { setInterval: () => 0 },
      console: {
        ...console,
        warn: () => {},
        error: () => {
          errors++;
        },
      },
    }
  );

  async function burst() {
    const results = await Promise.all(
      Array.from({ length: max + 12 }, (_, index) =>
        cartChangeRateLimit(
          new NextRequest(`http://127.0.0.1/api/cart/item-${index}`, {
            method: 'PUT',
          })
        )
      )
    );
    assert.equal(errors, 0, 'No requests should fall back to memory');
    const admitted = results.filter(result => result.allowed);
    assert.equal(admitted.length, max);
    assert.deepEqual(
      admitted.map(result => result.remainingRequests).sort((a, b) => a - b),
      Array.from({ length: max }, (_, i) => i)
    );
    const row = await prisma.rateLimit.findUniqueOrThrow({ where });
    assert.equal(row.count, max);
    assert.ok(row.resetTime.getTime() > Date.now());
    for (const result of results) {
      assert.equal(result.resetTime, row.resetTime.getTime());
      if (!result.allowed) assert.equal(result.remainingRequests, 0);
    }
  }

  try {
    assert.equal(await prisma.rateLimit.count({ where }), 0);
    await burst();
    await prisma.rateLimit.update({
      where,
      data: { resetTime: new Date(Date.now() - 1000) },
    });
    await burst();
    console.log(
      '✓ Concurrent cart changes respect the limit for new and expired windows'
    );
  } finally {
    try {
      await prisma.rateLimit.deleteMany({ where });
    } finally {
      await prisma.$disconnect();
    }
  }
}

run().catch((error: unknown) => {
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : 'Rate limit integration failed'
  );
  process.exitCode = 1;
});
