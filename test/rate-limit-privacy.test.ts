import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { NextRequest } from 'next/server';
import * as rateWindow from '../lib/rate-limit-window';
import { loadRoute } from './helpers/load-route';

type RateLimitModule = typeof import('../lib/rateLimit');
type Entry = { identifier: string; count: number; resetTime: Date };
const privateSentinel = 'synthetic-private-rate-limit-sentinel';

function harness() {
  const logs: unknown[][] = [];
  const intervals: Array<{ callback: () => void | Promise<void>; ms: number }> =
    [];
  const entries = new Map<string, Entry>();
  const state = {
    now: Date.UTC(2026, 10, 9),
    auth: 'user' as 'user' | 'anonymous' | 'error',
    userId: privateSentinel,
    databaseError: false,
    lookupError: false,
    cleanupError: false,
    authCalls: 0,
    cleanups: 0,
    memoryDeletes: 0,
  };
  class MemoryMap extends Map<string, { count: number; resetTime: Date }> {
    delete(key: string) {
      state.memoryDeletes++;
      return super.delete(key);
    }
  }
  class Clock extends Date {
    constructor(value?: string | number | Date) {
      super(
        value === undefined
          ? state.now
          : value instanceof Date
            ? value.getTime()
            : value
      );
    }
    static now() {
      return state.now;
    }
  }
  const database = {
    async deleteMany({
      where,
    }: {
      where: { identifier?: string; resetTime: { lt: Date } };
    }) {
      if (state.cleanupError) throw new Error(privateSentinel);
      state.cleanups++;
      for (const [key, entry] of entries) {
        if (
          (!where.identifier || key === where.identifier) &&
          entry.resetTime < where.resetTime.lt
        )
          entries.delete(key);
      }
    },
    async findUnique({ where }: { where: { identifier: string } }) {
      if (state.lookupError) throw new Error(privateSentinel);
      return entries.get(where.identifier) || null;
    },
  };
  const dependencies = {
    './rate-limit-window': rateWindow,
    './prisma': {
      prisma: {
        rateLimit: database,
        async $queryRaw(
          _sql: TemplateStringsArray,
          _id: string,
          identifier: string,
          windowMs: number,
          maxRequests: number
        ) {
          if (state.databaseError) throw new Error(privateSentinel);
          let entry = entries.get(identifier);
          if (!entry || entry.resetTime.getTime() <= state.now) {
            entry = {
              identifier,
              count: 0,
              resetTime: new Clock(state.now + windowMs),
            };
            entries.set(identifier, entry);
          }
          if (entry.count >= maxRequests) return [];
          entry.count++;
          return [{ ...entry }];
        },
      },
    },
    '@/lib/auth': {
      async auth() {
        state.authCalls++;
        if (state.auth === 'error') throw new Error(privateSentinel);
        return state.auth === 'user' ? { user: { id: state.userId } } : null;
      },
    },
  };
  const code = ts.transpileModule(
    readFileSync(new URL('../lib/rateLimit.ts', import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }
  ).outputText;
  const rateLimitModule = {} as RateLimitModule;
  runInNewContext(code, {
    exports: rateLimitModule,
    require(name: string) {
      assert.ok(
        name in dependencies,
        `Unexpected rate-limit dependency: ${name}`
      );
      return dependencies[name as keyof typeof dependencies];
    },
    console: Object.fromEntries(
      ['log', 'warn', 'error'].map(method => [
        method,
        (...args: unknown[]) => logs.push(args),
      ])
    ),
    Date: Clock,
    Map: MemoryMap,
    URL,
    Response,
    setInterval(callback: () => void | Promise<void>, ms: number) {
      intervals.push({ callback, ms });
      return 0;
    },
  });
  assert.equal(intervals.length, 2, 'Timers must be captured, never scheduled');
  const request = new Request(
    `http://127.0.0.1/${privateSentinel}?token=${privateSentinel}`,
    { headers: { 'x-forwarded-for': privateSentinel } }
  ) as NextRequest;
  function assertPrivateLogs() {
    assert.ok(
      logs.length > 0,
      'Failure/block paths must retain operational logs'
    );
    assert.ok(!JSON.stringify(logs).includes(privateSentinel));
    for (const args of logs) {
      assert.equal(
        args.length,
        1,
        'Logs must not attach identifiers or exceptions'
      );
      assert.equal(typeof args[0], 'string');
    }
  }
  return {
    rateLimitModule,
    request,
    state,
    entries,
    intervals,
    logs,
    assertPrivateLogs,
  };
}

function shopperRequest(path: string, method = 'GET', ip = '192.0.2.1') {
  return new Request(`http://127.0.0.1${path}`, {
    method,
    headers: { 'x-forwarded-for': ip },
  }) as NextRequest;
}

async function checkShopperLimits() {
  const h = harness();
  const {
    cartReadRateLimit,
    cartChangeRateLimit,
    orderRateLimit,
    paymentRateLimit,
    paymentCallbackRateLimit,
  } = h.rateLimitModule;
  for (const [limit, path, method, max, minutes, anonymousMax] of [
    [cartReadRateLimit, '/api/cart', 'GET', 120, 1, 30],
    [cartChangeRateLimit, '/api/cart', 'POST', 60, 1, 30],
    [orderRateLimit, '/api/orders', 'POST', 10, 5, 10],
    [paymentRateLimit, '/api/payments/create', 'POST', 5, 15, 5],
    [paymentCallbackRateLimit, '/api/payments/callback', 'GET', 5, 15, 5],
  ] as const) {
    const shared = shopperRequest(path, method);
    const alternate = shopperRequest(`/_next/data/build${path}.json`, method);
    const moved = shopperRequest(path, method, '192.0.2.2');
    h.state.userId = privateSentinel;
    h.state.auth = 'user';
    for (let count = 1; count <= max; count++) {
      const result = await limit(shared);
      assert.equal(result.allowed, true);
      assert.equal(result.remainingRequests, max - count);
      assert.equal(result.resetTime, h.state.now + minutes * 60_000);
    }
    assert.equal((await limit(shared)).allowed, false);
    assert.equal((await limit(alternate)).allowed, false);
    assert.equal((await limit(moved)).allowed, false);
    h.state.userId = 'second-buyer';
    assert.equal((await limit(shared)).remainingRequests, max - 1);

    h.state.auth = 'anonymous';
    for (let count = 1; count <= anonymousMax; count++) {
      assert.equal(
        (await limit(shared)).remainingRequests,
        anonymousMax - count
      );
    }
    assert.equal((await limit(shared)).allowed, false);
    assert.equal((await limit(alternate)).allowed, false);
    assert.equal((await limit(moved)).remainingRequests, anonymousMax - 1);
    h.state.now += minutes * 60_000 + 1;
    h.state.userId = privateSentinel;
    h.state.auth = 'user';
    assert.equal((await limit(shared)).remainingRequests, max - 1);
  }
  // Callback requests still have their full allowance after five attempts.
  h.state.userId = 'payment-buyer';
  const create = shopperRequest('/api/payments/create', 'POST');
  const callback = shopperRequest('/api/payments/callback');
  for (let i = 0; i < 5; i++)
    assert.equal((await paymentRateLimit(create)).allowed, true);
  assert.equal((await paymentRateLimit(create)).allowed, false);
  // The database refused it, so losing only the reset time cannot admit it.
  h.state.lookupError = true;
  assert.equal((await paymentRateLimit(create)).allowed, false);
  h.state.lookupError = false;
  assert.equal((await paymentCallbackRateLimit(callback)).remainingRequests, 4);

  h.state.auth = 'user';
  const before = h.state.authCalls;
  await h.rateLimitModule.searchSuggestionsRateLimit(h.request);
  assert.equal(h.state.authCalls, before, 'Search remains IP-only');
  h.assertPrivateLogs();
}

async function checkCartRoutes() {
  const h = harness();
  // Reject mutations at CSRF so no handler can reach the application database.
  const forbidden = () => Response.json({}, { status: 403 });
  const dependencies = {
    '@/lib/rateLimit': h.rateLimitModule,
    '@/lib/csrf': { validateCSRF: () => false, withCSRF: () => forbidden },
    'next/server': { NextResponse: Response },
    '@/lib/auth': { auth: async () => null },
    '@/lib/cart': {},
    '@/lib/json-input': {},
    '@/lib/listing-title': {},
    '@/lib/log': {},
    '@/lib/orderStock': {},
    '@/lib/prisma': {},
    '@sentry/nextjs': {},
  };
  const { GET, POST } = loadRoute<typeof import('../app/api/cart/route')>(
    'app/api/cart/route.ts',
    dependencies
  );
  const { PUT, DELETE } = loadRoute<
    typeof import('../app/api/cart/[id]/route')
  >('app/api/cart/[id]/route.ts', dependencies);
  const change = (method: 'PUT' | 'DELETE', id: string) => {
    const handler = method === 'PUT' ? PUT : DELETE;
    return handler(shopperRequest(`/api/cart/${id}?locale=fa`, method), {
      params: Promise.resolve({ id }),
    });
  };
  const post = () => POST(shopperRequest('/api/cart', 'POST'));
  const read = () => GET(shopperRequest('/api/cart?locale=en'));
  for (let i = 0; i < 58; i++) assert.equal((await post()).status, 403);
  assert.equal((await read()).headers.get('X-RateLimit-Remaining'), '119');
  assert.equal(
    (await change('PUT', 'one')).headers.get('X-RateLimit-Remaining'),
    '1'
  );
  assert.equal(
    (await change('DELETE', 'two')).headers.get('X-RateLimit-Remaining'),
    '0'
  );
  assert.equal((await change('PUT', 'three')).status, 429);
  assert.equal((await change('DELETE', 'four')).status, 429);
  assert.equal((await post()).status, 429);
  assert.equal((await read()).headers.get('X-RateLimit-Remaining'), '118');
  assert.deepEqual([...h.entries.keys()].sort(), [
    `user:${privateSentinel}:/api/cart:change`,
    `user:${privateSentinel}:/api/cart:read`,
  ]);
  h.state.auth = 'anonymous';
  for (let i = 0; i < 29; i++) assert.equal((await read()).status, 401);
  assert.equal((await post()).status, 403);
  assert.equal((await change('DELETE', 'five')).status, 429);
  assert.equal((await change('PUT', 'six')).status, 429);
  assert.equal((await read()).status, 429);
  h.assertPrivateLogs();
}

async function run() {
  await checkShopperLimits();
  await checkCartRoutes();
  console.log(
    '✓ Shopper limits isolate users, share cart changes and retain anonymous IP limits'
  );
  {
    const h = harness();
    const limiter = h.rateLimitModule.createRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      useUserRateLimit: true,
      userMaxRequests: 2,
    });
    const first = await limiter(h.request);
    assert.equal(first.allowed, true);
    assert.equal(first.remainingRequests, 1);
    assert.equal(first.resetTime, h.state.now + 60_000);
    const second = await limiter(h.request);
    assert.equal(second.allowed, true);
    assert.equal(second.remainingRequests, 0);
    const blocked = await limiter(h.request);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remainingRequests, 0);
    assert.equal(blocked.resetTime, first.resetTime);
    assert.ok([...h.entries.keys()][0].startsWith(`user:${privateSentinel}:`));
    h.state.now += 60_001;
    assert.equal((await limiter(h.request)).remainingRequests, 1);
    h.assertPrivateLogs();
  }
  {
    const h = harness();
    h.state.auth = 'error';
    const limiter = h.rateLimitModule.createRateLimiter({
      windowMs: 10_000,
      maxRequests: 1,
      useUserRateLimit: true,
      userMaxRequests: 5,
    });
    assert.equal((await limiter(h.request)).allowed, true);
    assert.equal((await limiter(h.request)).allowed, false);
    assert.ok([...h.entries.keys()][0].startsWith(`ip:${privateSentinel}:`));
    assert.equal(h.state.authCalls, 2);
    h.assertPrivateLogs();
  }
  {
    const h = harness();
    h.state.databaseError = true;
    const limiter = h.rateLimitModule.createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
    });
    let handled = 0;
    const wrapped = h.rateLimitModule.withRateLimit(
      limiter,
      async (_request, token: string) => {
        handled++;
        assert.equal(token, 'synthetic-handler-argument');
        return new Response('synthetic response');
      }
    );
    const first = await wrapped(h.request, 'synthetic-handler-argument');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('X-RateLimit-Remaining'), '1');
    assert.equal(
      first.headers.get('X-RateLimit-Reset'),
      String((h.state.now + 60_000) / 1000)
    );
    assert.equal(
      (await wrapped(h.request, 'synthetic-handler-argument')).status,
      200
    );
    const blocked = await wrapped(h.request, 'synthetic-handler-argument');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('Retry-After'), '60');
    assert.equal(blocked.headers.get('X-RateLimit-Remaining'), '0');
    assert.equal((await blocked.json()).retryAfter, 60);
    assert.equal(handled, 2, 'A blocked request must never reach the handler');
    assert.equal(h.state.authCalls, 0);

    h.state.now += 60_001;
    await h.intervals.find(interval => interval.ms === 60_000)!.callback();
    assert.equal(
      h.state.memoryDeletes,
      1,
      'Memory cleanup removes expired entries'
    );
    assert.equal((await limiter(h.request)).remainingRequests, 1);
    h.state.databaseError = false;
    assert.equal((await limiter(h.request)).remainingRequests, 1);
    assert.equal(
      h.entries.size,
      1,
      'Database admission resumes after recovery'
    );
    h.state.cleanupError = true;
    await h.intervals.find(interval => interval.ms === 300_000)!.callback();
    h.state.cleanupError = false;
    h.state.now += 60_001;
    await h.intervals.find(interval => interval.ms === 300_000)!.callback();
    assert.equal(
      h.entries.size,
      0,
      'Database cleanup still removes expired entries'
    );
    h.assertPrivateLogs();
  }
  console.log(
    '✓ Actual rate limiter keeps auth/DB failures, blocks and cleanup logs private while preserving admission/fallback semantics'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
