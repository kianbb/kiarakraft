import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import * as Sentry from '@sentry/nextjs';
import { render } from '@react-email/render';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { ignoreErrors } from '../lib/client-telemetry';
import * as telemetryPolicy from '../lib/telemetry-policy';
import * as jsonInput from '../lib/json-input';
import { isStagingDeployment } from '../lib/deployment-policy';
import { sendEmail } from '../lib/email/adapter';
import { getTestEmails } from '../lib/email/local';
import PasswordResetEmail from '../lib/email-templates/PasswordResetEmail';
import SellerVerificationEmail from '../lib/email-templates/SellerVerificationEmail';
import { loadRoute } from './helpers/load-route';

type TelemetryEnvelope = Parameters<
  ReturnType<typeof Sentry.createTransport>['send']
>[0];

const syntheticStreet = 'Test Street 42';

function malformedAddressRequest() {
  return new NextRequest('http://local.invalid/api/addresses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: syntheticStreet,
  });
}

async function parserException() {
  const error: unknown = await malformedAddressRequest()
    .json()
    .catch((error: unknown) => error);
  assert.ok(error instanceof SyntaxError);
  assert.ok(error.message.includes(syntheticStreet));
  return error;
}

async function testMalformedAddress() {
  const logs: string[] = [];
  const options = {
    console: { ...console, error: (line: string) => logs.push(line) },
  };
  const { POST } = loadRoute<typeof import('../app/api/addresses/route')>(
    'app/api/addresses/route.ts',
    {
      'next/server': { NextResponse: Response },
      '@/lib/json-input': jsonInput,
      '@/lib/auth': { auth: async () => ({ user: { id: 'synthetic-user' } }) },
      '@/lib/csrf': { withCSRF: (handler: unknown) => handler },
      '@/lib/db': { prisma: {} },
      zod: { z },
    },
    options
  );
  const response = await POST(malformedAddressRequest());
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'INVALID_JSON' });
  assert.equal(logs.join(''), '');
  await assert.rejects(
    jsonInput.readJsonInput(malformedAddressRequest(), z.object({}), 1024),
    { message: 'INVALID_JSON', status: 400 }
  );

  const { log } = loadRoute<typeof import('../lib/log')>(
    'lib/log.ts',
    { './telemetry-policy': telemetryPolicy },
    options
  );
  const parseError = await parserException();
  log.error('body_read_failed', {
    error: parseError,
    genericSyntaxError: new SyntaxError(syntheticStreet),
    driverError: {
      type: 'entity.parse.failed',
      message: syntheticStreet,
      stack: syntheticStreet,
    },
    wrappedMessage: parseError.message,
  });
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes(syntheticStreet));
  const fixedError = {
    name: 'SyntaxError',
    message: 'Syntax error details omitted',
  };
  assert.deepEqual(JSON.parse(logs[0]).fields, {
    error: fixedError,
    genericSyntaxError: fixedError,
    driverError: fixedError,
    wrappedMessage: fixedError.message,
  });
}

async function testAuthJsonBoundary() {
  const delegated: NextRequest[] = [];
  const { POST } = loadRoute<
    typeof import('../app/api/auth/[...nextauth]/route')
  >('app/api/auth/[...nextauth]/route.ts', {
    '@/lib/json-input': jsonInput,
    '@/lib/auth': {
      handlers: {
        POST: async (request: NextRequest) => {
          delegated.push(request);
          return new Response(await request.text());
        },
      },
    },
  });
  const request = (contentType: string, body: string) =>
    new NextRequest('http://local.invalid/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    });
  const rejected = await POST(request('application/json', syntheticStreet));
  assert.equal(rejected.status, 400);
  assert.deepEqual(await rejected.json(), { error: 'INVALID_JSON' });
  assert.equal(delegated.length, 0);

  for (const [type, body] of [
    ['application/json', '{"data":{"sample":true}}'],
    ['application/x-www-form-urlencoded', 'sample=true'],
  ]) {
    const original = request(type, body);
    assert.equal(await (await POST(original)).text(), body);
    assert.equal(delegated.at(-1), original);
  }
}

function testRedaction() {
  const phones = [
    '+98 (21) 5555-0100',
    '۰۹۱۲۳۴۵۶۷۸۹',
    '۰۹۱۲‑۳۴۵‑۶۷۸۹',
    '+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹',
    '٠٩١٢–٣٤٥\u2009٦٧٨٩',
    '۰۹۱۲\u200c۳۴۵\u00a0۶۷۸۹',
  ];
  const message = `Customer buyer@example.invalid, ${phones.join(', ')} at /reset?token=private-sentinel`;
  const scrubbedPhones = phones.map(() => '[redacted phone]').join(', ');
  const scrubbed = `Customer [redacted email], ${scrubbedPhones} at /reset`;
  const event = telemetryPolicy.redactTelemetryEvent<Sentry.Event>({
    message,
    exception: { values: [{ type: 'Error', value: message }] },
    logentry: { message, params: ['private-sentinel'] },
    request: {
      cookies: { session: 'private-sentinel' },
      headers: { Authorization: 'private-sentinel' },
      data: 'private-sentinel',
      query_string: 'token=private-sentinel',
    },
    breadcrumbs: [
      { message, data: { headers: 'private-sentinel' } },
      { category: 'console', message: 'private-sentinel' },
    ],
  });
  assert.equal(event.message, scrubbed);
  assert.equal(event.exception?.values?.[0]?.value, scrubbed);
  assert.deepEqual(event.logentry, { message: scrubbed });
  assert.equal(event.request, undefined);
  assert.equal(event.breadcrumbs?.length, 1);
  assert.equal(event.breadcrumbs[0].message, scrubbed);
  assert.equal(event.breadcrumbs[0].data, undefined);
  assert.equal(
    telemetryPolicy.redactTelemetryText('order ck123456789abc, 500ms'),
    'order ck123456789abc, 500ms'
  );
  assert.equal(
    telemetryPolicy.redactTelemetryText(
      '12345678-abcd-1234-abcd-123456789012 at /?key=private-sentinel'
    ),
    '12345678-abcd-1234-abcd-123456789012 at /'
  );

  const output: string[] = [];
  const write = (line: string) => output.push(line);
  const { log } = loadRoute<typeof import('../lib/log')>(
    'lib/log.ts',
    { './telemetry-policy': telemetryPolicy },
    {
      env: { NODE_ENV: 'production' },
      console: { ...console, info: write, warn: write, error: write },
    }
  );
  log.info('ignored_info');
  log.warn('delivery_warning', {
    message,
    nested: { Cookie: 'private-sentinel', authorization: 'private-sentinel' },
  });
  log.error('job_failed', {
    attempts: 3,
    body: 'private-sentinel',
    phoneNumber: 5555550100,
  });
  assert.equal(output.length, 2);
  assert.ok(
    output.every(
      line => !line.includes('private-sentinel') && !line.includes('\n')
    )
  );
  const [warn, error] = output.map(line => JSON.parse(line));
  assert.match(warn.timestamp, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  assert.equal(warn.level, 'warn');
  assert.equal(warn.event, 'delivery_warning');
  assert.deepEqual(warn.fields, { message: scrubbed, nested: {} });
  assert.equal(error.level, 'error');
  assert.deepEqual(error.fields, { attempts: 3 });

  const info: string[] = [];
  const { log: localLog } = loadRoute<typeof import('../lib/log')>(
    'lib/log.ts',
    { './telemetry-policy': telemetryPolicy },
    {
      globals: {
        process: {
          env: { NODE_ENV: 'development' },
          stdout: { write: (line: string) => info.push(line) },
        },
      },
    }
  );
  localLog.info('delivery_detail', { message });
  assert.equal(info.length, 1);
  assert.ok(info[0].endsWith('\n'));
  assert.equal(JSON.parse(info[0]).level, 'info');
  assert.equal(JSON.parse(info[0]).fields.message, scrubbed);
}

async function testClientBoundaries() {
  const error = new Error('Synthetic render failure for buyer@example.invalid');
  const pageError = new Error(error.message);
  const idle: (() => Promise<void>)[] = [];
  const telemetry = loadRoute<typeof import('../lib/client-telemetry')>(
    'lib/client-telemetry.ts',
    {},
    {
      globals: {
        window: Object.assign(new EventTarget(), {
          requestIdleCallback: (callback: () => Promise<void>) =>
            idle.push(callback),
        }),
        document: { readyState: 'complete' },
      },
    }
  );
  const captured: unknown[] = [];
  const logs: unknown[][] = [];
  const dependencies = {
    react: { ...React, useEffect: (effect: () => void) => effect() },
    'react/jsx-runtime': jsxRuntime,
    'next-intl': {
      useLocale: () => 'fa',
      useTranslations: () => (key: string) => key,
    },
    'next/link': 'a',
    'lucide-react': { AlertTriangle: 'svg', RefreshCw: 'svg' },
    '@/components/ui/button': { Button: 'button' },
    '@/lib/client-telemetry': telemetry,
  };
  const options = {
    console: { ...console, error: (...args: unknown[]) => logs.push(args) },
  };
  const { ErrorBoundary } = loadRoute<
    typeof import('../components/providers/ErrorBoundary')
  >('components/providers/ErrorBoundary.tsx', dependencies, options);
  const { default: LocaleError } = loadRoute<
    typeof import('../app/[locale]/error')
  >('app/[locale]/error.tsx', dependencies, options);
  const boundary = new ErrorBoundary({ children: null });
  const renderFailures = () => {
    boundary.componentDidCatch(error);
    const fallback = LocaleError({ error: pageError, retry: () => {} });
    assert.doesNotMatch(JSON.stringify(fallback), /buyer@example.invalid/);
  };
  renderFailures();
  assert.equal(captured.length, 0);
  telemetry.startClientTelemetry(async () => ({
    captureException(exception) {
      captured.push(exception);
      return 'event-id';
    },
    captureRouterTransitionStart() {},
  }));
  await idle[0]();
  renderFailures();
  assert.equal(captured.length, 2);
  assert.equal(captured[0], error);
  assert.equal(captured[1], pageError);
  assert.equal(logs.length, 4);
  assert.ok(!JSON.stringify(logs).includes('buyer@example.invalid'));
}

async function testRequestHook() {
  for (const runtime of ['nodejs', 'edge']) {
    const calls: string[] = [];
    let enabled = false;
    const { register, onRequestError } = loadRoute<
      typeof import('../instrumentation')
    >(
      'instrumentation.ts',
      {
        '@sentry/nextjs': {
          isEnabled: () => enabled,
          captureRequestError: () => calls.push('capture'),
        },
        get './sentry.server.config'() {
          calls.push('server');
          return {};
        },
        get './sentry.edge.config'() {
          calls.push('edge');
          return {};
        },
        '@/lib/staging-database': {
          verifyStagingDatabaseTargets: async () => calls.push('staging check'),
        },
        '@/lib/security-config': {
          initializeSecurityConfig: () => calls.push('security check'),
        },
      },
      {
        env: { NEXT_RUNTIME: runtime },
        console: { ...console, log() {} },
      }
    );
    // The SDK callback is gated independently of the Next.js request hook.
    const capture = () =>
      onRequestError(
        new Error('Synthetic request failure'),
        { method: 'GET', path: '/synthetic', headers: {} },
        {
          routerKind: 'App Router',
          routePath: '/synthetic',
          routeType: 'route',
        }
      );
    capture();
    assert.deepEqual(calls, []);
    await register();
    enabled = true;
    capture();
    assert.deepEqual(
      calls,
      runtime === 'nodejs'
        ? ['server', 'staging check', 'security check', 'capture']
        : ['edge', 'capture']
    );
  }
}

async function testEmailAdapter() {
  const previousEnv = process.env;
  const previousFetch = globalThis.fetch;
  const previousCwd = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), 'kk-mail-'));
  const requests: Array<{ url: string; headers: Headers; body: unknown }> = [];
  const message = {
    to: ['buyer@kiarakraft.invalid', 'seller@kiarakraft.invalid'],
    subject: 'بازیابی آزمایشی',
    text: 'پیام آزمایشی',
    html: '<p>پیام آزمایشی</p>',
    idempotencyKey: 'notification/synthetic-job',
  };
  const failure = { success: false, error: 'Email delivery failed' };
  let response = () => Response.json({ id: 'resend-synthetic-id' });
  globalThis.fetch = async (input, init) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return response();
  };

  try {
    process.chdir(directory);
    process.env = { NODE_ENV: 'production' };
    assert.deepEqual(await sendEmail(message), failure);
    Object.assign(process.env, {
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: ' ',
    });
    assert.deepEqual(await sendEmail(message), failure);
    Object.assign(process.env, {
      RESEND_API_KEY: 'test-provider-key',
      KK_ISOLATED: '1',
    });
    assert.deepEqual(await sendEmail(message), failure);
    delete process.env.KK_ISOLATED;
    process.env.EMAIL_PROVIDER = 'unknown';
    assert.deepEqual(await sendEmail(message), failure);
    assert.equal(requests.length, 0);
    await assert.rejects(readdir('.local/mail'), { code: 'ENOENT' });

    process.env = { NODE_ENV: 'test' };
    assert.deepEqual(
      await sendEmail({ ...message, html: '', text: '' }),
      failure
    );
    const captured = await sendEmail(message);
    assert.ok(captured.success);
    assert.equal(captured.provider, 'test');
    assert.deepEqual(getTestEmails(), [
      { ...message, messageId: captured.messageId },
    ]);
    await assert.rejects(readdir('.local/mail'), { code: 'ENOENT' });

    process.env = {
      NODE_ENV: 'production',
      KK_ISOLATED: '1',
      EMAIL_PROVIDER: 'development',
    };
    const written = await sendEmail(message);
    assert.ok(written.success);
    assert.equal(written.provider, 'development');
    const filename = join('.local', 'mail', `${written.messageId}.eml`);
    assert.deepEqual(await readdir('.local/mail'), [
      `${written.messageId}.eml`,
    ]);
    assert.equal((await stat(filename)).mode & 0o777, 0o600);
    const contents = await readFile(filename, 'utf8');
    assert.match(
      contents,
      /To: buyer@kiarakraft\.invalid,\r\n seller@kiarakraft\.invalid\r\n/
    );
    const subject = contents.split('\r\nDate:')[0].split('Subject: ')[1];
    assert.equal(
      Array.from(subject.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g), match =>
        Buffer.from(match[1], 'base64').toString('utf8')
      ).join(''),
      message.subject
    );
    assert.match(contents, /Content-Type: multipart\/alternative/);
    assert.ok(contents.includes(Buffer.from(message.text).toString('base64')));
    assert.ok(contents.includes(Buffer.from(message.html).toString('base64')));
    assert.equal(requests.length, 0);

    process.env = {
      NODE_ENV: 'production',
      RESEND_API_KEY: 'test-provider-key',
    };
    assert.deepEqual(await sendEmail(message), {
      success: true,
      provider: 'resend',
      messageId: 'resend-synthetic-id',
    });
    const [request] = requests;
    assert.equal(request.url, 'https://api.resend.com/emails');
    assert.equal(
      request.headers.get('Idempotency-Key'),
      message.idempotencyKey
    );
    assert.deepEqual(request.body, {
      from: 'noreply@kiarakraft.com',
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    const { html: _html, ...textOnly } = message;
    for (const fail of [
      () => Response.json({ message: 'Synthetic rejection' }, { status: 422 }),
      () => Response.json({}),
      () => {
        throw new Error('Synthetic connection failure');
      },
    ]) {
      response = fail;
      assert.deepEqual(await sendEmail(textOnly), failure);
    }
    assert.equal(requests.length, 4);
    assert.deepEqual(await readdir('.local/mail'), [
      `${written.messageId}.eml`,
    ]);
  } finally {
    process.chdir(previousCwd);
    globalThis.fetch = previousFetch;
    process.env = previousEnv;
    await rm(directory, { recursive: true, force: true });
  }
}

async function run() {
  await testMalformedAddress();
  await testAuthJsonBoundary();
  testRedaction();
  await testClientBoundaries();
  await testRequestHook();
  await testEmailAdapter();
  for (const [locale, direction, resetTitle, sellerInstruction] of [
    ['fa', 'rtl', 'بازیابی رمز عبور', 'برای مدیریت فروشگاه خود'],
    ['en', 'ltr', 'Password Reset', 'Manage your shop'],
  ] as const) {
    const resetUrl = `https://example.invalid/${locale}/reset-password?token=synthetic`;
    const reset = await render(
      PasswordResetEmail({ userName: 'Synthetic', locale, resetUrl })
    );
    assert.ok(reset.includes(`dir="${direction}"`));
    assert.ok(reset.includes(resetTitle));
    assert.ok(reset.includes(resetUrl));
    const seller = await render(
      SellerVerificationEmail({
        sellerName: 'Synthetic',
        shopName: 'Synthetic Shop',
        action: 'verify',
        locale,
      })
    );
    assert.ok(seller.includes(sellerInstruction));
  }

  const configurations: Parameters<typeof Sentry.init>[0][] = [];
  const dsn = 'https://test@sentry.example.invalid/1';
  for (const filename of [
    'instrumentation-client.ts',
    'sentry.server.config.ts',
    'sentry.edge.config.ts',
  ]) {
    const isBrowser = filename === 'instrumentation-client.ts';
    const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    for (const mode of ['missing', 'server', 'public', 'staging', 'preview']) {
      const recorded: Parameters<typeof Sentry.init>[0][] = [];
      let browserLoad: (() => Promise<unknown>) | undefined;
      const env = {
        NODE_ENV: 'production',
        ...(mode === 'server' ? { SENTRY_DSN: dsn } : {}),
        ...(['public', 'staging', 'preview'].includes(mode)
          ? { NEXT_PUBLIC_SENTRY_DSN: dsn }
          : {}),
        ...(mode === 'staging'
          ? { KK_DEPLOYMENT_MODE: 'staging', SENTRY_DSN: dsn }
          : {}),
        ...(mode === 'preview'
          ? { VERCEL_ENV: 'preview', SENTRY_DSN: dsn }
          : {}),
        ...(['staging', 'preview'].includes(mode)
          ? { NEXT_PUBLIC_KK_STAGING: 'true' }
          : {}),
      };
      vm.runInNewContext(code, {
        exports: {},
        process: {
          env,
          platform: process.platform,
          version: process.version,
          memoryUsage: process.memoryUsage,
        },
        require: (id: string) => {
          if (id === '@sentry/nextjs')
            return {
              init: (options: Parameters<typeof Sentry.init>[0]) =>
                recorded.push(options),
              withStaticSpan: Sentry.withStaticSpan,
              httpIntegration: (options: object) => ({ name: 'Http', options }),
            };
          if (id === './lib/client-telemetry')
            return {
              ignoreErrors,
              startClientTelemetry(load: () => Promise<unknown>) {
                browserLoad = load;
              },
            };
          if (id === './lib/telemetry-policy') return telemetryPolicy;
          if (id === './lib/deployment-policy')
            return { isStagingDeployment: () => isStagingDeployment(env) };
          throw new Error('Unexpected dependency in telemetry configuration');
        },
      });
      if (browserLoad) await browserLoad();
      assert.equal(
        recorded.length,
        Number(mode === 'public' || (mode === 'server' && !isBrowser)),
        `${filename} in ${mode}`
      );
      if (mode === 'public') {
        assert.equal(recorded[0].dsn, dsn);
        assert.equal(
          recorded[0].tracesSampleRate,
          filename.includes('edge') ? 0.05 : 0.1
        );
        configurations.push(recorded[0]);
        if (filename === 'sentry.server.config.ts') {
          const integrations = recorded[0].integrations;
          assert.equal(typeof integrations, 'function');
          if (typeof integrations === 'function') {
            const defaults = [
              { name: 'Http' },
              { name: 'ProcessSession' },
              { name: 'EventFilters' },
            ];
            assert.deepEqual(
              JSON.parse(JSON.stringify(integrations(defaults))),
              [
                { name: 'EventFilters' },
                {
                  name: 'Http',
                  options: {
                    disableIncomingRequestSpans: true,
                    sessions: false,
                  },
                },
              ]
            );
          }
        }
      }
    }
  }

  const captured: TelemetryEnvelope[] = [];
  const trace = {
    trace_id: '11111111111111111111111111111111',
    span_id: '1111111111111111',
    parent_span_id: '2222222222222222',
    op: 'http.server',
    status: 'internal_error',
    origin: 'auto.http.nextjs',
  } as const;
  // Capture through the installed SDK's real event pipeline and an in-memory
  // transport. A DSN is syntactic only; the transport never accesses its host.
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Dependency tests must not use external HTTP');
  };
  try {
    for (const configuration of configurations) {
      Sentry.init({
        ...configuration,
        dsn,
        defaultIntegrations: false,
        integrations: [],
        debug: false,
        tracesSampleRate: 0,
        transport: () => ({
          send: async (envelope: TelemetryEnvelope) => {
            captured.push(envelope);
            return { statusCode: 200 };
          },
          flush: async () => true,
        }),
      });
      Sentry.captureEvent({
        message: 'Synthetic operational error',
        level: 'error',
        user: { email: 'private-sentinel@kiarakraft.invalid' },
        request: {
          url: 'https://example.invalid/reset?token=private-sentinel',
          headers: { authorization: 'private-sentinel' },
          data: 'private-sentinel',
        },
        extra: { resetLink: 'private-sentinel' },
        breadcrumbs: [
          {
            message: 'Breadcrumb for buyer@example.invalid',
            data: { secret: 'private-sentinel' },
          },
        ],
        contexts: {
          synthetic: { secret: 'private-sentinel' },
          trace: {
            trace_id: '11111111111111111111111111111111',
            span_id: '1111111111111111',
            data: { token: 'private-sentinel' },
          },
        },
        tags: {
          component: 'synthetic',
          url: 'private-sentinel',
          userAgent: 'private-sentinel',
        },
      });
      Sentry.captureEvent({
        type: 'transaction',
        transaction: '/reset?token=private-sentinel',
        start_timestamp: 1,
        timestamp: 2,
        sdkProcessingMetadata: {
          dynamicSamplingContext: {
            trace_id: '11111111111111111111111111111111',
            public_key: 'test',
            transaction: '/reset?token=private-sentinel',
          },
        },
        contexts: {
          trace: {
            ...trace,
            data: { body: 'private-sentinel' },
            tags: { detail: 'private-sentinel' },
          },
        },
      });
      const parseError = await parserException();
      Sentry.captureException(parseError);
      Sentry.captureEvent({
        exception: { values: [{ type: 'Error', value: parseError.message }] },
      });
      assert.equal(await Sentry.flush(2000), true);
      await Sentry.close(2000);
    }
    assert.equal(
      captured.length,
      12,
      'Each runtime config must emit scrubbed errors and a transaction'
    );
    const transactions = captured
      .flatMap<TelemetryEnvelope[1][number]>(([, items]) => items)
      .filter(([header]) => header.type === 'transaction');
    assert.equal(transactions.length, 3);
    for (const [, event] of transactions) {
      assert.deepEqual((event as Sentry.Event).contexts?.trace, trace);
    }
    const payload = JSON.stringify(captured);
    assert.ok(payload.includes('Synthetic operational error'));
    assert.ok(payload.includes('Breadcrumb for [redacted email]'));
    assert.ok(!payload.includes('buyer@example.invalid'));
    assert.ok(!payload.includes(syntheticStreet));
    const parserValues = captured
      .flatMap<TelemetryEnvelope[1][number]>(([, items]) => items)
      .flatMap(([, item]) => (item as Sentry.Event).exception?.values ?? [])
      .filter(exception => exception.value === 'Syntax error details omitted');
    assert.equal(parserValues.length, 6);
    assert.ok(
      !payload.includes('private-sentinel'),
      'Unrestricted context and reset URLs must not reach the transport'
    );
  } finally {
    globalThis.fetch = previousFetch;
    await Sentry.close(2000);
  }
  console.log(
    '✓ Email adapter, template rendering, telemetry startup gates and Node SDK event redaction passed'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
