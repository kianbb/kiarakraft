import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as Sentry from '@sentry/nextjs';
import nodemailer from 'smtp-mailer';
import { render } from '@react-email/render';
import { createElement } from 'react';
import * as telemetryPolicy from '../lib/telemetry-policy';
import { isStagingDeployment } from '../lib/deployment-policy';
import { loadRoute } from './helpers/load-route';

function testRedaction() {
  const message =
    'Customer buyer@example.invalid, +98 (21) 5555-0100, ۰۹۱۲۳۴۵۶۷۸۹ at /reset?token=private-sentinel';
  const scrubbed =
    'Customer [redacted email], [redacted phone], [redacted phone] at /reset';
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

async function run() {
  testRedaction();
  await testRequestHook();
  // Real SDKs compose only synthetic in-memory content; no delivery provider.
  const mailer = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const message = await mailer.sendMail({
    from: 'sender@kiarakraft.invalid',
    to: 'buyer@kiarakraft.invalid',
    subject: 'بازیابی آزمایشی',
    text: 'پیام آزمایشی بدون ارسال واقعی',
  });
  assert.deepEqual(message.envelope.to, ['buyer@kiarakraft.invalid']);
  assert.match(message.message.toString(), /Subject: =\?UTF-8/i);
  assert.ok(
    (
      await render(createElement('p', null, 'Synthetic recovery content'))
    ).includes('Synthetic recovery content')
  );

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
          if (id === './lib/telemetry-policy') return telemetryPolicy;
          if (id === './lib/deployment-policy')
            return { isStagingDeployment: () => isStagingDeployment(env) };
          throw new Error('Unexpected dependency in telemetry configuration');
        },
      });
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

  const captured: unknown[] = [];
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
          send: async (envelope: unknown) => {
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
            trace_id: '11111111111111111111111111111111',
            span_id: '1111111111111111',
            data: { body: 'private-sentinel' },
          },
        },
      });
      assert.equal(await Sentry.flush(2000), true);
      await Sentry.close(2000);
    }
    assert.equal(
      captured.length,
      6,
      'Each runtime config must emit a scrubbed error and transaction'
    );
    const payload = JSON.stringify(captured);
    assert.ok(payload.includes('Synthetic operational error'));
    assert.ok(payload.includes('Breadcrumb for [redacted email]'));
    assert.ok(!payload.includes('buyer@example.invalid'));
    assert.ok(
      !payload.includes('private-sentinel'),
      'Unrestricted context and reset URLs must not reach the transport'
    );
  } finally {
    globalThis.fetch = previousFetch;
    await Sentry.close(2000);
  }
  console.log(
    '✓ Installed mail/render composition, telemetry startup gates and Node SDK event redaction passed'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
