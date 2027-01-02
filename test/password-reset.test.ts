import * as jsonInput from '../lib/json-input';
import * as policy from '../lib/deployment-policy';
import * as invites from '../lib/invites';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import * as rules from '../lib/password-rules';
import { shopHandle } from '../lib/shop-handle';
import * as resets from '../lib/password-reset';
import * as rateWindow from '../lib/rate-limit-window';
import { loadRoute } from './helpers/load-route';

type User = {
  id: string;
  email: string;
  name: string;
  password: string;
  passwordChangedAt: Date | null;
};
type Token = {
  id: string;
  userId: string;
  token: string;
  used: boolean;
  expiresAt: Date;
};
type State = { user: User; tokens: Token[]; sequence: number };
type ResetDatabase = Parameters<typeof resets.issuePasswordReset>[0];
type Handler = (request: NextRequest) => Promise<Response>;

// A rollback-aware in-memory adapter for actual helper/handler unit tests.
// PostgreSQL row-lock and concurrency semantics are tested separately.
function fixture() {
  let state: State = {
    user: {
      id: 'reset-unit-user',
      email: 'reset@example.invalid',
      name: 'Synthetic',
      password: 'synthetic-old-hash',
      passwordChangedAt: null,
    },
    tokens: [],
    sequence: 0,
  };
  let failWrite = false;
  let lookupFailure = false;
  let accountLookups = 0;
  let tokenReads = 0;
  const client = (get: () => State) => ({
    async $queryRaw(strings: TemplateStringsArray, id: string) {
      assert.match(strings.join('?'), /FOR UPDATE$/);
      return get().user.id === id ? [{ ...get().user }] : [];
    },
    user: {
      async findUnique({ where }: { where: { email?: string; id?: string } }) {
        if (lookupFailure) throw new Error('Synthetic lookup failure');
        return get().user.email === where.email || get().user.id === where.id
          ? { ...get().user }
          : null;
      },
      async update({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<User>;
      }) {
        assert.equal(where.id, get().user.id);
        if (failWrite) throw new Error('synthetic-private-error-detail');
        Object.assign(get().user, data);
        return get().user;
      },
    },
    auditLog: { create: async () => ({}) },
    passwordResetToken: {
      async findUnique({ where }: { where: { token: string } }) {
        tokenReads++;
        const row = get().tokens.find(item => item.token === where.token);
        return row ? { ...row, user: { ...get().user } } : null;
      },
      async create({ data }: { data: Omit<Token, 'id' | 'used'> }) {
        const row = { ...data, id: `token-${++get().sequence}`, used: false };
        get().tokens.push(row);
        return row;
      },
      async updateMany({
        where,
      }: {
        where: Token & { expiresAt: { gt: Date } };
      }) {
        const row = get().tokens.find(
          item =>
            item.id === where.id &&
            item.userId === where.userId &&
            item.token === where.token &&
            !item.used &&
            item.expiresAt > where.expiresAt.gt
        );
        if (row) row.used = true;
        return { count: row ? 1 : 0 };
      },
      async deleteMany({
        where,
      }: {
        where: { userId: string; id?: { not: string } };
      }) {
        get().tokens = get().tokens.filter(
          item => item.userId !== where.userId || item.id === where.id?.not
        );
        return { count: 0 };
      },
    },
  });
  const database = {
    ...client(() => state),
    async $queryRaw(sql: TemplateStringsArray, lower: string) {
      accountLookups++;
      if (lookupFailure) throw new Error('Synthetic lookup failure');
      assert.match(sql.join('?'), /lower\(email/);
      return state.user.email.toLowerCase() === lower
        ? [{ ...state.user }]
        : [];
    },
    async $transaction<T>(callback: (tx: unknown) => Promise<T>) {
      const pending = structuredClone(state);
      const result = await callback(client(() => pending));
      state = pending;
      return result;
    },
  } as unknown as ResetDatabase;
  return {
    database,
    state: () => state,
    reads: () => tokenReads,
    lookups: () => accountLookups,
    failWrite: (value: boolean) => {
      failWrite = value;
    },
    failLookup: (value: boolean) => {
      lookupFailure = value;
    },
  };
}

async function run() {
  const store = fixture();
  const sent: Array<{ resetUrl: string; locale: string }> = [];
  let deliveryFailed = false;
  let hashes = 0;
  const security = loadRoute<{
    validatePasswordComplexity: (password: string) => {
      valid: boolean;
      errors: string[];
    };
    validateEmail: (email: string) => boolean;
  }>('lib/auth-security.ts', {
    './prisma': { prisma: {} },
    './password-rules': rules,
  });
  const deferred: Array<() => Promise<void>> = [];
  const errors: unknown[][] = [];
  const dependencies = {
    'next/server': {
      NextResponse,
      after: (task: () => Promise<void>) => deferred.push(task),
    },
    '@/lib/log': {
      log: {
        error(...args: unknown[]) {
          errors.push(args);
        },
        info() {},
      },
    },
    '@/lib/prisma': { prisma: store.database },
    '@/lib/csrf': { withCSRF: (handler: Handler) => handler },
    '@/lib/rateLimit': {
      authRateLimit: {},
      withRateLimit: (_: unknown, handler: Handler) => handler,
    },
    '@/lib/deployment-policy': policy,
    '@/lib/invites': invites,
    '@/lib/password-reset': resets,
    '@/lib/auth-security': security,
    zod: { z },
    bcryptjs: {
      hash: async (_value: string, rounds: number) => {
        hashes++;
        assert.equal(rounds, 12);
        return 'synthetic-new-hash';
      },
    },
    '@/lib/email': {
      isValidEmail: () => true,
      checkEmailRateLimit: () => ({ allowed: true, remaining: 2 }),
      getResetUrl: (token: string, locale: string) =>
        `http://localhost/${locale}/reset-password?token=${token}`,
      sendEmail: async ({
        react,
      }: {
        react: { resetUrl: string; locale: string };
      }) => {
        sent.push(react);
        return { success: !deliveryFailed, error: 'synthetic-provider-detail' };
      },
    },
    '@/lib/email-templates/PasswordResetEmail': (props: unknown) => props,
  };
  const forgot = loadRoute<{ POST: Handler }>(
    'app/api/auth/forgot-password/route.ts',
    dependencies
  );
  const reset = loadRoute<{ POST: Handler; GET: Handler }>(
    'app/api/auth/reset-password/route.ts',
    dependencies
  );
  function request(path: string, body?: unknown) {
    return new NextRequest(
      `http://localhost/api/auth/${path}`,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }
    );
  }
  const forgotRequest = (email: string) =>
    forgot.POST(request('forgot-password', { email, locale: 'en' }));
  const tokenFromMail = () =>
    new URL(sent.at(-1)!.resetUrl).searchParams.get('token')!;
  const password = 'Synthetic!62-choice';
  const resetRequest = (token: string, value = password) =>
    reset.POST(
      request('reset-password', {
        token,
        password: value,
        confirmPassword: value,
      })
    );

  const disabled = loadRoute<{ POST: Handler }>(
    'app/api/auth/forgot-password/route.ts',
    {
      ...dependencies,
      '@/lib/deployment-policy': { isStagingDeployment: () => true },
    }
  );
  const inactive = await disabled.POST(
    request('forgot-password', { email: 'reset@example.invalid' })
  );
  assert.equal(inactive.status, 503);
  assert.equal(deferred.length, 0);
  assert.equal(store.lookups(), 0);
  store.state().user.email = 'Reset@Example.invalid';
  const known = await forgotRequest('  RESET@EXAMPLE.INVALID  ');
  assert.equal(known.status, 200);
  const knownBody = await known.json();
  assert.equal(store.lookups(), 0);
  assert.equal(sent.length, 0);
  assert.equal(store.state().tokens.length, 0);
  assert.equal(deferred.length, 1);
  await deferred.shift()!();
  const first = tokenFromMail();
  assert.match(first, /^v1\.0\.[A-Za-z0-9_-]{43}$/);
  assert.equal(
    store.state().tokens[0].token,
    resets.passwordResetDigest(first)
  );
  assert.ok(
    !JSON.stringify(store.state().tokens).includes(first),
    'Only digests may be stored'
  );
  assert.equal(sent[0].locale, 'en');
  store.state().user.email = 'reset@example.invalid';
  const unknown = await forgotRequest('missing@example.invalid');
  async function sameAnswer(response: Response) {
    assert.equal(response.status, known.status);
    assert.deepEqual([...response.headers], [...known.headers]);
    assert.deepEqual(await response.json(), knownBody);
    assert.equal(deferred.length, 1);
    await deferred.shift()!();
  }
  await sameAnswer(unknown);
  const ambiguous = loadRoute<{ POST: Handler }>(
    'app/api/auth/forgot-password/route.ts',
    {
      ...dependencies,
      '@/lib/prisma': {
        prisma: {
          ...store.database,
          $queryRaw: async () => [
            { ...store.state().user, email: 'Reset@example.invalid' },
            { ...store.state().user, email: 'ReSET@example.invalid' },
          ],
        },
      },
    }
  );
  const ambiguousResult = await ambiguous.POST(
    request('forgot-password', { email: 'reset@example.invalid', locale: 'en' })
  );
  await sameAnswer(ambiguousResult);
  assert.equal(sent.length, 1);
  store.failLookup(true);
  await sameAnswer(await forgotRequest('reset@example.invalid'));
  store.failLookup(false);
  deliveryFailed = true;
  await sameAnswer(await forgotRequest('reset@example.invalid'));
  assert.deepEqual(errors, [
    ['password_reset_lookup_failed'],
    ['password_reset_delivery_failed'],
  ]);
  deliveryFailed = false;
  const current = tokenFromMail();
  assert.notEqual(current, first);
  assert.equal(
    (await reset.GET(request('reset-password?token=' + first))).status,
    400
  );
  const preview = await reset.GET(request('reset-password?token=' + current));
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('cache-control'), 'no-store');
  assert.equal((await preview.json()).email, 'reset@example.invalid');

  // Legacy plaintext and database digests themselves are never usable bearers.
  const reads = store.reads();
  for (const invalid of [
    'a'.repeat(64),
    resets.passwordResetDigest(current)!,
    'v1.0.short',
    'x'.repeat(81),
  ]) {
    assert.equal((await resetRequest(invalid)).status, 400);
  }
  assert.equal(store.reads(), reads);
  assert.equal(hashes, 0);
  for (const invalid of ['x'.repeat(73), 'چ'.repeat(37)]) {
    assert.equal((await resetRequest(current, invalid)).status, 400);
  }
  assert.equal(hashes, 0, 'Oversized passwords must fail before bcrypt');

  const expiry = store.state().tokens[0].expiresAt;
  store.state().tokens[0].expiresAt = new Date(0);
  assert.equal((await resetRequest(current)).status, 400);
  assert.equal(
    (await reset.GET(request('reset-password?token=' + current))).status,
    400
  );
  store.state().tokens[0].expiresAt = expiry;
  store.state().tokens[0].used = true;
  assert.equal((await resetRequest(current)).status, 400);
  store.state().tokens[0].used = false;
  assert.equal(hashes, 0, 'Expired/used tokens must fail before bcrypt');
  const older = `v1.0.${randomBytes(32).toString('base64url')}`;
  store.state().tokens.push({
    id: 'older-link',
    userId: store.state().user.id,
    token: resets.passwordResetDigest(older)!,
    used: false,
    expiresAt: expiry,
  });

  const before = structuredClone(store.state());
  store.failWrite(true);
  assert.equal((await resetRequest(current)).status, 500);
  assert.deepEqual(
    store.state(),
    before,
    'Credential failure must roll back token claim'
  );
  store.failWrite(false);
  const succeeded = await resetRequest(current);
  assert.equal(succeeded.status, 200);
  assert.equal(store.state().user.password, 'synthetic-new-hash');
  assert.equal(store.state().tokens[0].used, true);
  assert.equal(
    store.state().tokens.length,
    1,
    'Recovery must invalidate all other links'
  );
  assert.equal((await resetRequest(older)).status, 400);
  assert.equal((await resetRequest(current)).status, 400);
  assert.equal(
    (await reset.GET(request('reset-password?token=' + current))).status,
    400
  );
  assert.equal(
    await resets.issuePasswordReset(
      store.database,
      store.state().user.id,
      0,
      Date.now()
    ),
    null,
    'A stale credential snapshot must not issue a link'
  );
  const version = store.state().user.passwordChangedAt!.getTime();
  assert.equal(
    await resets.issuePasswordReset(
      store.database,
      store.state().user.id,
      version,
      version
    ),
    null,
    'A request that began before recovery must not survive it'
  );

  // Header lies cannot bypass the streaming limit. No partial parsing/work.
  for (const handler of [forgot.POST, reset.POST]) {
    const body = JSON.stringify({
      email: 'reset@example.invalid',
      extra: 'x'.repeat(resets.MAX_RESET_BODY_BYTES),
    });
    const response = await handler(
      new NextRequest('http://localhost/api/auth/reset-password', {
        method: 'POST',
        headers: { 'content-length': '1' },
        body,
      })
    );
    assert.equal(response.status, 413);
    assert.equal(
      (
        await handler(
          new NextRequest('http://localhost/api/auth/reset-password', {
            method: 'POST',
            body: '{',
          })
        )
      ).status,
      400
    );
  }

  // An untrusted stream must not hold an oversized request open by leaving
  // cancel() pending. This tests the real bounded reader, not a copy.
  const hostile = new Request('http://localhost', {
    method: 'POST',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(resets.MAX_RESET_BODY_BYTES + 1));
      },
      cancel: () => new Promise(() => {}),
    }),
    duplex: 'half',
  } as RequestInit);
  await assert.rejects(
    resets.readResetBody(hostile),
    (error: unknown) =>
      error instanceof resets.ResetInputError && error.status === 413
  );

  assert.equal(deferred.length, 0, 'Invalid input must not schedule work');
  const stalled = fixture();
  const started = Promise.withResolvers<void>();
  const slowMail = loadRoute<{ POST: Handler }>(
    'app/api/auth/forgot-password/route.ts',
    {
      ...dependencies,
      '@/lib/prisma': { prisma: stalled.database },
      '@/lib/email': {
        ...dependencies['@/lib/email'],
        sendEmail: () => {
          started.resolve();
          return new Promise<never>(() => {});
        },
      },
    }
  );
  const response = await Promise.race([
    slowMail.POST(
      request('forgot-password', {
        email: 'reset@example.invalid',
        locale: 'en',
      })
    ),
    started.promise,
  ]);
  assert.ok(response, 'Delivery started before the response');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), knownBody);
  void deferred.shift()!();
  await started.promise;

  const changing = fixture();
  const overtaken = fixture();
  const sentBefore = sent.length;
  const delayedForgot = loadRoute<{ POST: Handler }>(
    'app/api/auth/forgot-password/route.ts',
    {
      ...dependencies,
      '@/lib/prisma': { prisma: overtaken.database },
      '@/lib/rateLimit': {
        authRateLimit: {},
        withRateLimit:
          (_config: unknown, handler: Handler) =>
          async (request: NextRequest) => {
            overtaken.state().user.passwordChangedAt = new Date(Date.now() + 1);
            return handler(request);
          },
      },
    }
  );
  assert.equal(
    (
      await delayedForgot.POST(
        request('forgot-password', { email: 'reset@example.invalid' })
      )
    ).status,
    200
  );
  await deferred.shift()!();
  assert.equal(overtaken.state().tokens.length, 0);
  assert.equal(
    sent.length,
    sentBefore,
    'A request delayed by the limiter must not mint a link after recovery'
  );
  const legacyCurrent = 'legacy-current-'.repeat(10);
  const accountRoute = loadRoute<{ POST: Handler }>(
    'app/api/account/password/route.ts',
    {
      ...dependencies,
      '@/lib/prisma': { prisma: changing.database },
      '@/lib/auth': {
        auth: async () => ({ user: { id: changing.state().user.id } }),
      },
      bcryptjs: {
        compare: async (value: string) => {
          assert.equal(value, legacyCurrent);
          return true;
        },
        hash: async () => 'synthetic-changed-hash',
      },
    }
  );
  for (const [value, valid] of [
    ['ababaBA1', true],
    ['Ab1!xyxyxy', true],
    ['Ab1!xxxx', false],
    ['Ab1!xxxz', true],
    ['Ab1!qwerty', false],
    ['Abcdefg1', true],
    ['Abcdef1', false],
    ['Aa1!' + 'شک'.repeat(17), true],
    ['Aa1!' + 'شک'.repeat(17) + 'a', false],
  ] as const) {
    const browser = rules.failedPasswordRules(value);
    const server = security.validatePasswordComplexity(value);
    assert.equal(browser.length === 0, valid);
    assert.equal(server.valid, valid);
    assert.deepEqual(
      server.errors,
      browser.map(rule => rule.error)
    );
  }
  const freshPassword = 'Aa1!'.repeat(18);
  assert.equal(security.validatePasswordComplexity(freshPassword).valid, true);
  assert.equal(
    security.validatePasswordComplexity(freshPassword + 'x').valid,
    false
  );
  assert.equal(
    security.validatePasswordComplexity('Aa1!' + 'چx'.repeat(23)).valid,
    false
  );
  const changed = await accountRoute.POST(
    request('account/password', {
      currentPassword: legacyCurrent,
      newPassword: freshPassword,
      confirmPassword: freshPassword,
    })
  );
  assert.equal(
    changed.status,
    200,
    'A legacy current password above72 bytes must remain usable to select a bounded new password'
  );
  assert.equal(changing.state().user.password, 'synthetic-changed-hash');
  assert.equal(shopHandle('  --Clay  &  WOOD---  '), 'clay-wood');
  assert.equal(shopHandle('a'.repeat(29) + ' b'), 'a'.repeat(29));
  assert.equal(shopHandle('b'.repeat(40)), 'b'.repeat(30));
  for (const name of ['سفال لالجین', 'آب', '--', 'x', 'ab']) {
    assert.match(shopHandle(name), /^shop-[a-z0-9]{8}$/);
  }
  assert.match(shopHandle('a'.repeat(20) + ' bb', true), /^a{20}-[a-z0-9]{8}$/);
  const register = loadRoute<{ POST: Handler }>(
    'app/api/auth/register/route.ts',
    {
      '@/lib/json-input': jsonInput,
      '@/lib/shop-handle': { shopHandle },
      ...dependencies,
      '@/lib/db': { prisma: {} },
      '@/lib/captcha': { verifyHumanUser: async () => ({ isHuman: true }) },
    }
  );
  const seller = {
    name: 'Maker',
    email: 'maker@example.invalid',
    role: 'SELLER',
    password: freshPassword,
    shopName: 'Clay',
    displayName: 'Maker',
  };
  for (const invalid of [
    { name: ' ' },
    { shopName: ' ' },
    { displayName: ' ' },
    ...['name', 'shopName', 'displayName', 'region'].map(field => ({
      [field]: 'a'.repeat(101),
    })),
    { bio: 'a'.repeat(501) },
  ]) {
    const response = await register.POST(
      request('register', { ...seller, ...invalid })
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'INVALID_INPUT');
  }
  for (const tooLong of [freshPassword + 'x', 'Aa1!' + 'چx'.repeat(23)]) {
    const attempt = await accountRoute.POST(
      request('account/password', {
        currentPassword: legacyCurrent,
        newPassword: tooLong,
        confirmPassword: tooLong,
      })
    );
    assert.equal(attempt.status, 400);
    const registration = await register.POST(
      request('register', {
        email: 'new@example.invalid',
        password: tooLong,
        name: 'Synthetic',
      })
    );
    assert.equal(registration.status, 400);
  }
  const sessions = loadRoute<{
    isSessionValid: (id: string, version: number) => Promise<boolean>;
    invalidateUserSessions: (id: string) => Promise<void>;
  }>('lib/session-manager.ts', {
    '@/lib/prisma': { prisma: changing.database },
    'next/headers': { cookies: () => ({}) },
  });
  const previousVersion = changing.state().user.passwordChangedAt!.getTime();
  assert.equal(
    await sessions.isSessionValid(changing.state().user.id, previousVersion),
    true
  );
  assert.equal(
    await sessions.isSessionValid(changing.state().user.id, 0),
    false
  );
  await sessions.invalidateUserSessions(changing.state().user.id);
  assert.ok(
    changing.state().user.passwordChangedAt!.getTime() > previousVersion
  );
  assert.equal(
    await sessions.isSessionValid(changing.state().user.id, previousVersion),
    false
  );

  // Exercise the shared limiter wrapper too: reset GETs carry bearer tokens in
  // the query, so a denied request must never log the complete URL.
  const logged: string[] = [];
  const limiterExports: {
    withRateLimit?: (
      limiter: () => Promise<{
        allowed: boolean;
        remainingRequests: number;
        resetTime: number;
      }>,
      handler: Handler
    ) => Handler;
  } = {};
  const rateSource = readFileSync(
    new URL('../lib/rateLimit.ts', import.meta.url),
    'utf8'
  );
  const dependenciesForLimiter: Record<string, unknown> = {
    'next/server': { NextRequest },
    './prisma': { prisma: {} },
    './rate-limit-window': rateWindow,
    '@/lib/auth': { auth: async () => null },
  };
  runInNewContext(
    ts.transpileModule(rateSource, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText,
    {
      exports: limiterExports,
      URL,
      Response,
      setInterval: () => 0,
      console: {
        ...console,
        warn: (...values: unknown[]) => logged.push(values.join(' ')),
      },
      require: (name: string) => {
        assert.ok(name in dependenciesForLimiter);
        return dependenciesForLimiter[name];
      },
    }
  );
  const denied = limiterExports.withRateLimit!(
    async () => ({
      allowed: false,
      remainingRequests: 0,
      resetTime: Date.now() + 1000,
    }),
    async () => assert.fail('Denied limiter must not invoke handler')
  );
  assert.equal(
    (await denied(request('reset-password?token=' + current))).status,
    429
  );
  assert.ok(logged.includes('Rate limit exceeded.'));
  assert.ok(logged.every(line => !line.includes('/api/auth/reset-password')));
  assert.ok(
    logged.every(
      line =>
        !line.includes(current) &&
        !line.includes('?token=') &&
        !line.includes('http://')
    )
  );
  console.log(
    '✓ Reset handlers: digest storage, legacy rejection, generic responses, bounded inputs, rollback and replay rejection'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
