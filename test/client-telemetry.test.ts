import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import * as runtime from 'react/jsx-runtime';
import * as policy from '../lib/telemetry-policy';
import { loadRoute } from './helpers/load-route';

type Options = Parameters<typeof import('@sentry/nextjs').init>[0];

function browser({
  dsn = 'https://test@example.invalid/1',
  staging = false,
  safari = false,
  offline = false,
} = {}) {
  const calls: string[] = [];
  const errors: unknown[] = [];
  const routes: string[][] = [];
  const configs: Options[] = [];
  const scheduled: (() => Promise<void>)[] = [];
  const window = Object.assign(new EventTarget(), {
    requestIdleCallback: safari
      ? undefined
      : (run: () => Promise<void>) => {
          calls.push('idle');
          scheduled.push(run);
        },
    setTimeout(run: () => Promise<void>) {
      calls.push('timer');
      scheduled.push(run);
    },
  });
  const globals = {
    window,
    document: { readyState: safari ? 'complete' : 'interactive' },
  };
  const console = {
    ...globalThis.console,
    error: () => calls.push('error'),
    warn: () => calls.push('warn'),
    log: () => calls.push('log'),
  };
  const telemetry = loadRoute<typeof import('../lib/client-telemetry')>(
    'lib/client-telemetry.ts',
    {},
    { globals, console }
  );
  const instrumentation = loadRoute<typeof import('../instrumentation-client')>(
    'instrumentation-client.ts',
    {
      './lib/client-telemetry': telemetry,
      './lib/telemetry-policy': policy,
      get '@sentry/nextjs'() {
        calls.push('import');
        if (offline) throw new Error('Offline');
        return {
          init(options: Options) {
            calls.push('init');
            configs.push(options);
          },
          browserTracingIntegration: (options: unknown) => ({
            name: 'BrowserTracing',
            options,
          }),
          withStaticSpan: (fn: unknown) => fn,
          captureException(error: unknown) {
            calls.push('capture');
            errors.push(error);
          },
          captureRouterTransitionStart: (...args: string[]) =>
            routes.push(args),
        };
      },
    },
    {
      globals,
      console,
      env: {
        NEXT_PUBLIC_SENTRY_DSN: dsn,
        NEXT_PUBLIC_KK_STAGING: String(staging),
      },
    }
  );
  function checkDetached() {
    for (const event of ['error', 'unhandledrejection', 'load'])
      assert.equal(getEventListeners(window, event).length, 0, event);
  }
  return {
    calls,
    errors,
    routes,
    configs,
    scheduled,
    telemetry,
    checkDetached,
    navigate: instrumentation.onRouterTransitionStart,
    load: () => window.dispatchEvent(new Event('load')),
    fail: (error: unknown) =>
      window.dispatchEvent(Object.assign(new Event('error'), { error })),
    reject: (reason: unknown) =>
      window.dispatchEvent(
        Object.assign(new Event('unhandledrejection'), { reason })
      ),
  };
}

for (const config of [{ dsn: '' }, { staging: true }]) {
  test(`no listeners or SDK import for ${JSON.stringify(config)}`, async () => {
    const page = browser(config);
    page.checkDetached();
    page.telemetry.reportClientError(new Error('boundary'));
    page.navigate('/fa', 'push');
    page.load();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(page.calls, []);
    assert.deepEqual(page.routes, []);
  });
}

test('load then idle initializes once, drains both listeners and forwards later navigation', async () => {
  const page = browser();
  const error = new Error('early');
  const rejection = new Error('rejected');
  page.fail(error);
  page.navigate('/fa', 'push');
  assert.deepEqual(page.calls, []);
  page.load();
  page.load();
  assert.deepEqual(page.calls, ['idle']);
  const ready = page.scheduled[0]();
  page.reject(rejection);
  await ready;
  page.checkDetached();
  page.fail(new Error('handled by SDK'));
  page.reject(new Error('handled by SDK'));
  assert.deepEqual(page.calls, [
    'idle',
    'import',
    'init',
    'capture',
    'capture',
  ]);
  assert.deepEqual(page.errors, [error, rejection]);
  page.navigate('/fa/cart', 'replace');
  assert.deepEqual(page.routes, [['/fa/cart', 'replace']]);
  const options = page.configs[0];
  assert.equal(options.beforeSend, policy.redactTelemetryEvent);
  assert.equal(options.beforeSendSpan, policy.redactTelemetrySpan);
  assert.equal(options.tracesSampleRate, 0.1);
  assert.deepEqual(structuredClone(options.initialScope), {
    tags: { component: 'client' },
  });
  assert.deepEqual(structuredClone(options.ignoreErrors), [
    'Non-Error promise rejection captured',
    'ResizeObserver loop limit exceeded',
    'NetworkError',
    'Failed to fetch',
    'ChunkLoadError',
    'Loading chunk',
  ]);
  assert.equal(typeof options.integrations, 'function');
  if (typeof options.integrations === 'function') {
    assert.deepEqual(
      options.integrations([
        { name: 'BrowserSession' },
        { name: 'GlobalHandlers' },
      ]),
      [{ name: 'GlobalHandlers' }]
    );
  }
});

test('already loaded without requestIdleCallback uses a timer and keeps only ten reports', async () => {
  const page = browser({ safari: true });
  assert.deepEqual(page.calls, ['timer']);
  const errors = Array.from({ length: 14 }, (_, i) => new Error(String(i)));
  errors.forEach((error, i) => (i % 2 ? page.reject(error) : page.fail(error)));
  await page.scheduled[0]();
  assert.deepEqual(page.errors, errors.slice(0, 10));
  page.checkDetached();
});

test('an offline import drops the queue silently and detaches both listeners', async () => {
  const page = browser({ offline: true });
  page.load();
  page.reject(new Error('early'));
  await page.scheduled[0]();
  page.checkDetached();
  page.telemetry.reportClientError(new Error('later'));
  page.navigate('/en', 'push');
  assert.deepEqual(page.calls, ['idle', 'import']);
  assert.deepEqual(page.routes, []);
});

test('the localized error page shares the loader and reports each exception once', async () => {
  const page = browser();
  const { default: ErrorPage } = loadRoute<
    typeof import('../app/[locale]/error')
  >(
    'app/[locale]/error.tsx',
    {
      '@/lib/client-telemetry': page.telemetry,
      react: {
        useEffect: (effect: () => void) => {
          effect();
          effect();
        },
      },
      'next-intl': {
        useLocale: () => 'fa',
        useTranslations: () => (key: string) => key,
      },
      'next/link': 'a',
      'react/jsx-runtime': runtime,
      '@/components/ui/button': { Button: 'button' },
    },
    { console: { ...console, error: () => {} } }
  );
  const early = new Error('early render');
  const later = new Error('later render');
  ErrorPage({ error: early, retry() {} });
  assert.deepEqual(page.calls, []);
  page.load();
  await page.scheduled[0]();
  ErrorPage({ error: later, retry() {} });
  assert.deepEqual(page.errors, [early, later]);
  assert.equal(page.configs.length, 1);
});

test('ignored early errors and primitive rejections leave all ten slots available', async () => {
  const page = browser();
  for (const reason of ['rejected', 0, null, undefined]) page.reject(reason);
  page.fail(new Error('TypeError: Failed to fetch /api'));
  page.reject(new Error('Loading chunk 42 failed'));
  page.fail('ResizeObserver loop limit exceeded');
  page.fail(Object.assign(new Error('offline'), { name: 'NetworkError' }));
  page.telemetry.reportClientError(new Error('ChunkLoadError'));
  page.fail(new Error('Non-Error promise rejection captured with value: null'));
  const errors = Array.from({ length: 10 }, (_, i) => new Error(String(i)));
  errors.forEach(page.fail);
  page.load();
  await page.scheduled[0]();
  assert.deepEqual(page.errors, errors);
});

test('late init replaces default page-load tracing and keeps navigation tracing', async () => {
  const page = browser();
  page.load();
  await page.scheduled[0]();
  const configure = page.configs[0].integrations;
  assert.ok(typeof configure === 'function');
  const integrations = configure([
    { name: 'BrowserSession' },
    { name: 'BrowserTracing' },
    { name: 'GlobalHandlers' },
  ]);
  assert.deepEqual(structuredClone(integrations), [
    {
      name: 'BrowserTracing',
      options: { instrumentPageLoad: false, instrumentNavigation: true },
    },
    { name: 'GlobalHandlers' },
  ]);
});
