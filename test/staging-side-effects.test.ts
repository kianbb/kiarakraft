import en from '../locales/en.json';
import fa from '../locales/fa.json';
import * as methods from '../lib/payments/methods';
import { escapeHtml } from '../lib/input-sanitization';
import { z } from 'zod';
import * as telemetryPolicy from '../lib/telemetry-policy';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

type Env = Record<string, string | undefined>;
const accidentalKeys = {
  RESEND_API_KEY: 'test-provider-key',
  CLOUDINARY_API_KEY: 'synthetic',
  CLOUDINARY_API_SECRET: 'synthetic',
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: 'synthetic',
  VAPID_PUBLIC_KEY: 'synthetic',
  VAPID_PRIVATE_KEY: 'synthetic',
  NEXT_PUBLIC_PLAUSIBLE_DOMAIN: 'synthetic.invalid',
};

function load<T>(
  filename: string,
  env: Env,
  dependencies: Record<string, unknown>
) {
  const policyCode = ts.transpileModule(
    readFileSync(
      new URL('../lib/deployment-policy.ts', import.meta.url),
      'utf8'
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }
  ).outputText;
  const policy = {};
  runInNewContext(policyCode, { exports: policy, process: { env }, URL });
  const modules = {
    ...dependencies,
    './lib/telemetry-policy': telemetryPolicy,
    './lib/client-telemetry': {
      startClientTelemetry: () => assert.fail('Unexpected browser telemetry'),
    },
    './deployment-policy': policy,
    '@/lib/deployment-policy': policy,
    './lib/deployment-policy': policy,
    '../deployment-policy': policy,
  };
  const code = ts.transpileModule(
    readFileSync(new URL(`../${filename}`, import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: filename.replace(/\.mjs$/, '.ts'),
    }
  ).outputText;
  const exports = {};
  runInNewContext(code, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `Unexpected side-effect dependency: ${name}`);
      return modules[name as keyof typeof modules];
    },
    process: { env },
    Buffer,
    Response,
    URL,
    setInterval: () => 0,
    console: { log: () => {}, warn: () => {}, error: () => {} },
  });
  return exports as T;
}

function cloudinary(env: Env) {
  const calls = { config: 0, upload: 0, destroy: 0, resources: 0, sign: 0 };
  const provider = {
    config: () => {
      calls.config++;
    },
    uploader: {
      upload_stream: (
        _options: unknown,
        callback: (error: null, result: object) => void
      ) => {
        calls.upload++;
        return {
          end: () =>
            callback(null, {
              public_id: 'synthetic',
              secure_url: 'https://images.example.invalid/synthetic.png',
              width: 1,
              height: 1,
              format: 'png',
              bytes: 1,
            }),
        };
      },
      destroy: async () => {
        calls.destroy++;
        return { result: 'ok' };
      },
    },
    api: {
      resources: async () => {
        calls.resources++;
        return { resources: [] };
      },
    },
    utils: {
      api_sign_request: () => {
        calls.sign++;
        return 'synthetic-signature';
      },
    },
  };
  type Cloudinary = {
    cloudinary: typeof provider;
    uploadImageToCloudinary: (buffer: Buffer) => Promise<unknown>;
    deleteImageFromCloudinary: (id: string) => Promise<boolean>;
    listAssetsInFolder: (folder: string) => Promise<unknown[]>;
  };
  return {
    module: load<Cloudinary>('lib/cloudinary.ts', env, {
      cloudinary: { v2: provider },
    }),
    calls,
  };
}

function email(env: Env) {
  const calls = { resendInit: 0, local: 0 };
  class Resend {
    constructor() {
      calls.resendInit++;
    }
  }
  const capture = () => {
    calls.local++;
    return 'synthetic-email';
  };
  const dependencies = {
    resend: { Resend },
    './local': {
      recordTestEmail: capture,
      writeDevelopmentEmail: capture,
    },
  };
  return {
    module: load<{
      sendEmail: (
        options: object
      ) => Promise<{ success: boolean; provider?: string }>;
    }>('lib/email/adapter.ts', env, dependencies),
    calls,
  };
}

// Use the real text escaping inside the isolated loader, which also
// prevents the notification rate-limit timer from keeping the suite alive.
const { sanitizeNotificationData, sanitizeText } = load<
  typeof import('../lib/security')
>(
  'lib/security.ts',
  {},
  { './input-sanitization': { escapeHtml }, 'sanitize-html': {}, zod: { z } }
);

function notifications(env: Env) {
  const calls = { vapid: 0, push: 0, email: 0, reads: 0, subscription: 0 };
  const content = { email: '', push: '', idempotencyKey: '' };
  const loadedModule = load<{
    sendNotification: (
      notification: object,
      channels?: string[],
      options?: { idempotencyKey?: string }
    ) => Promise<Array<{ success: boolean }>>;
    subscribeToPush: (
      id: string,
      subscription: object
    ) => Promise<{ success: boolean }>;
    VAPID_PUBLIC_KEY_CLIENT?: string;
  }>('lib/notifications.ts', env, {
    '@/lib/prisma': {
      prisma: {
        user: {
          findUnique: async () => {
            calls.reads++;
            return { email: 'synthetic@example.invalid', name: 'Synthetic' };
          },
        },
        pushSubscription: {
          findMany: async () => {
            calls.reads++;
            return [
              {
                id: 'synthetic',
                endpoint: 'https://push.example.invalid',
                p256dh: 'synthetic',
                auth: 'synthetic',
              },
            ];
          },
          upsert: async () => {
            calls.subscription++;
          },
        },
        notificationLog: { create: async () => ({}) },
      },
    },
    '@/lib/email/adapter': {
      sendEmail: async ({
        html,
        idempotencyKey,
      }: {
        html: string;
        idempotencyKey?: string;
      }) => {
        content.email = html;
        content.idempotencyKey = idempotencyKey ?? '';
        calls.email++;
        return { success: true };
      },
    },
    'web-push': {
      __esModule: true,
      default: {
        setVapidDetails: () => {
          calls.vapid++;
        },
        sendNotification: async (_subscription: unknown, payload: string) => {
          content.push = JSON.parse(payload).body;
          calls.push++;
        },
      },
    },
    '@/lib/security': {
      sanitizeText,
      sanitizeCustomerName: (value: string) => value,
      sanitizeNotificationData,
      filterSensitiveData: (value: object) => value,
      checkNotificationRateLimit: () => ({ allowed: true }),
    },
  });
  return { module: loadedModule, calls, content };
}

async function identityRoute(filename: string, env: Env) {
  const calls = { auth: 0, body: 0 };
  const route = load<{
    POST: (request: object) => Promise<{ status: number }>;
  }>(filename, env, {
    'next/server': {
      NextResponse: {
        json: (_data: unknown, options: { status: number }) => ({
          status: options.status,
        }),
      },
    },
    '@/lib/jobs/schedule': { scheduleDueJobs() {} },
    '@/lib/auth': {
      auth: async () => {
        calls.auth++;
        return null;
      },
    },
    '@/lib/prisma': { prisma: {} },
    '@/lib/cloudinary': {},
    '@/lib/file-validation': {},
    '@/lib/cache': {},
    '@/lib/identity-fingerprint': {},
    '@/lib/json-input': {},
    '@/lib/seller-onboarding-input': {},
    '@/lib/seller-document-store': {},
    '@/lib/seller-document-provider': {},
    '@/lib/seller-documents': {},
    '@/lib/csrf': { withCSRF: (handler: unknown) => handler },
    '@/lib/rateLimit': {
      withRateLimit: (_config: unknown, handler: unknown) => handler,
    },
    '@sentry/nextjs': {},
    crypto: {},
  });
  const response = await route.POST({
    json: () => {
      calls.body++;
    },
    formData: () => {
      calls.body++;
    },
  });
  return { response, calls };
}

type Element = { type: unknown; props: Record<string, unknown> };

function renderedElements(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(renderedElements);
  if (!value || typeof value !== 'object') return [];
  const element = value as Partial<Element>;
  if (!('type' in element) || !element.props) return [];
  return [element as Element, ...renderedElements(element.props.children)];
}

async function sellerOnboardingRendering() {
  const jsx = (type: unknown, props: Record<string, unknown>) => ({
    type,
    props,
  });
  const flags = {
    SELLER_IDENTITY_COLLECTION_ENABLED: 'true',
    SELLER_DOCUMENT_COLLECTION_ENABLED: 'true',
  };
  const production = { KK_DEPLOYMENT_MODE: 'production' };
  for (const locale of ['en', 'fa']) {
    const props = { params: Promise.resolve({ locale }) };
    for (const [env, identityEnabled, documentsEnabled] of [
      [production, false, false],
      [
        {
          ...production,
          ...flags,
          SELLER_IDENTITY_COLLECTION_ENABLED: 'false',
        },
        false,
        false,
      ],
      [
        {
          ...production,
          ...flags,
          SELLER_DOCUMENT_COLLECTION_ENABLED: 'false',
        },
        true,
        false,
      ],
      [{ ...production, ...flags }, true, true],
      [{ ...production, ...flags, VERCEL_ENV: 'preview' }, false, false],
      [{ ...flags, KK_DEPLOYMENT_MODE: 'staging' }, false, false],
      [{ ...production, ...flags, KK_ISOLATED: '1' }, false, false],
    ] as const) {
      const runtime = { jsx, jsxs: jsx };
      const onboarding = load<{ default: (props: object) => Promise<Element> }>(
        'app/[locale]/seller/onboarding/page.tsx',
        env,
        {
          'react/jsx-runtime': runtime,
          'next/navigation': {
            redirect: (path: string) => {
              throw new Error('Redirect to ' + path);
            },
          },
          '@/lib/auth': { auth: async () => ({ user: { role: 'SELLER' } }) },
          './onboarding-form': 'IdentityForm',
        }
      );
      if (identityEnabled) {
        const tree = await onboarding.default(props);
        assert.equal(tree.type, 'IdentityForm');
        assert.equal(tree.props.documentsEnabled, documentsEnabled);
      } else {
        await assert.rejects(onboarding.default(props), {
          message: `Redirect to /${locale}/seller`,
        });
      }

      const dashboard = load<{ default: () => Promise<Element> }>(
        'app/[locale]/seller/page.tsx',
        env,
        {
          'react/jsx-runtime': runtime,
          'next/server': { connection: async () => {} },
          './seller-dashboard': 'SellerDashboard',
        }
      );
      assert.equal(
        (await dashboard.default()).props.identityCollectionEnabled,
        identityEnabled
      );
    }
  }
}

const renderingOrigin = 'https://layout.example.invalid';
function renderedResourceUrls(elements: Element[]): URL[] {
  return elements.flatMap(({ props }) => {
    const references = ['src', 'href'].flatMap(name =>
      typeof props[name] === 'string' ? [props[name] as string] : []
    );
    for (const name of ['srcSet', 'imageSrcSet']) {
      if (typeof props[name] !== 'string') continue;
      for (const candidate of (props[name] as string).split(',')) {
        const reference = candidate.trim().split(/\s+/)[0];
        if (reference) references.push(reference);
      }
    }
    return references.map(reference => new URL(reference, renderingOrigin));
  });
}

async function rendering(env: Env, locale = 'fa') {
  const jsx = (type: unknown, props: Record<string, unknown>) => ({
    type,
    props,
  });
  const dependencies = {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next-intl/server': {
      getMessages: async () => ({}),
      getTranslations: async () => (key: string) => key,
      setRequestLocale: () => {},
    },
    '@/components/providers/Providers': { Providers: 'Providers' },
    '@/components/layout/Navbar': { __esModule: true, default: 'Navbar' },
    '@/lib/public-contact': { contactPoint: () => undefined },
    '@/components/layout/Footer': { __esModule: true, default: 'Footer' },
    '@/components/seo/StructuredData': { StructuredData: 'StructuredData' },
    '@/components/ServiceWorkerRegistration': {
      __esModule: true,
      default: 'ServiceWorker',
    },
    '@/components/PWAInstallPrompt': {
      __esModule: true,
      default: 'PWAInstall',
    },
    '@vercel/speed-insights/next': { SpeedInsights: 'TelemetrySpeed' },
    '@vercel/analytics/react': { Analytics: 'TelemetryAnalytics' },
    '@/lib/fonts': {
      inter: { variable: 'inter' },
      vazirmatn: { variable: 'vazirmatn' },
    },
  };
  const layout = load<{
    default: (props: object) => Promise<Element>;
    generateMetadata: (
      props: object
    ) => Promise<{ robots: { index: boolean; follow: boolean } }>;
  }>('app/[locale]/layout.tsx', env, dependencies);
  const props = {
    children: 'Synthetic content',
    params: Promise.resolve({ locale }),
  };
  const tree = await layout.default(props);
  const metadata = await layout.generateMetadata(props);
  const elements = renderedElements(tree);
  const robots = await load<{ GET: () => Promise<Response> }>(
    'app/robots.txt/route.ts',
    env,
    {}
  ).GET();
  const config = load<{
    default: {
      env: { NEXT_PUBLIC_KK_STAGING: string; NEXT_PUBLIC_SENTRY_DSN: string };
      images: { remotePatterns: unknown[] };
      headers: () => Promise<
        Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>
      >;
    };
  }>('next.config.mjs', env, {
    'next-intl/plugin': {
      __esModule: true,
      default: () => (value: unknown) => value,
    },
    '@sentry/nextjs/config': {
      withSentryConfig: () => assert.fail('Unexpected Sentry build wrapper'),
    },
  }).default;
  const headers = await config.headers();
  return {
    banner: elements.findIndex(
      element => element.type === 'p' && element.props.children === 'preview'
    ),
    navbar: elements.findIndex(element => element.type === 'Navbar'),
    elementTypes: new Set(elements.map(element => element.type)),
    resourceUrls: renderedResourceUrls(elements),
    metadata,
    robots,
    config,
    noindex: headers.some(
      entry =>
        entry.source === '/:path*' &&
        entry.headers.some(
          header =>
            header.key === 'X-Robots-Tag' &&
            header.value === 'noindex, nofollow, noarchive'
        )
    ),
  };
}

async function operatorInstructions(env: Env, staging: boolean) {
  const config = load<{
    default: (options: {
      requestLocale: Promise<string>;
    }) => Promise<{ messages: typeof fa }>;
  }>('i18n/request.ts', env, {
    'next-intl/server': { getRequestConfig: (create: unknown) => create },
    '../locales/en.json': en,
    '../locales/fa.json': fa,
  });
  for (const [locale, original] of Object.entries({ fa, en })) {
    const { messages } = await config.default({
      requestLocale: Promise.resolve(locale),
    });
    if (!staging) {
      assert.equal(messages, original);
      continue;
    }
    const { operatorOrders: orders, admin } = messages;
    const originalOrders = original.operatorOrders;
    const notice = originalOrders.previewOrder;
    for (const key of [
      'moneyHeld',
      'cancelled',
      'returned',
      'stockUnavailable',
    ] as const) {
      assert.ok(orders[key].includes(notice), key);
      assert.ok(!orders[key].includes(originalOrders.moneyHeld), key);
    }
    assert.ok(orders.moneyHeld.includes(originalOrders.cancelled));
    assert.ok(orders.returned.includes(originalOrders.returned));
    assert.ok(
      orders.stockUnavailable.includes(originalOrders.previewStockUnavailable)
    );
    assert.ok(
      !orders.stockUnavailable.includes(originalOrders.stockUnavailable)
    );
    assert.equal(orders.amount, originalOrders.previewAmount);
    assert.equal(orders.mismatch, originalOrders.previewMismatch);
    assert.equal(admin.outside, `${original.admin.previewReceived} ${notice}`);
    assert.ok(!admin.outside.includes(original.admin.outside));
  }
}

async function run() {
  await sellerOnboardingRendering();
  const notice = {
    userId: 'synthetic-buyer',
    type: 'order_paid',
    data: { orderId: 'synthetic-order', locale: 'en' },
  };
  const stagingModes: Env[] = [
    { KK_DEPLOYMENT_MODE: 'staging' },
    { KK_DEPLOYMENT_MODE: 'staging', VERCEL_ENV: 'production' },
    { VERCEL_ENV: 'preview' },
    { KK_DEPLOYMENT_MODE: 'production', VERCEL_ENV: 'preview' },
  ];
  for (const mode of [
    {},
    { KK_DEPLOYMENT_MODE: 'production' },
    ...stagingModes,
  ]) {
    await operatorInstructions(mode, stagingModes.includes(mode));
    const paymentAdapters = {
      './methods': methods,
      './adapters/offline': { OfflineAdapter: 'synthetic-offline' },
    };
    for (const gateway of [undefined, 'OFFLINE']) {
      assert.equal(
        load<{ getOfflinePaymentAdapter: () => string }>(
          'lib/payments/index.ts',
          { ...mode, PAYMENT_GATEWAY: gateway },
          paymentAdapters
        ).getOfflinePaymentAdapter(),
        'synthetic-offline'
      );
    }
    for (const gateway of ['ZARINPAL', 'IDPAY', 'unexpected', '']) {
      assert.equal(
        load<{ getOfflinePaymentAdapter: () => null }>(
          'lib/payments/index.ts',
          { ...mode, PAYMENT_GATEWAY: gateway },
          paymentAdapters
        ).getOfflinePaymentAdapter(),
        null
      );
    }
  }
  for (const mode of stagingModes) {
    const env: Env = {
      ...accidentalKeys,
      ...mode,
      SELLER_IDENTITY_COLLECTION_ENABLED: 'true',
      SELLER_DOCUMENT_COLLECTION_ENABLED: 'true',
    };
    const upload = cloudinary(env);
    assert.equal(upload.calls.config, 0);
    await assert.rejects(
      upload.module.uploadImageToCloudinary(Buffer.from('synthetic')),
      /disabled in staging/
    );
    assert.throws(
      () => upload.module.cloudinary.uploader.upload_stream({}, () => {}),
      /disabled in staging/
    );
    assert.throws(
      () => upload.module.cloudinary.api.resources(),
      /disabled in staging/
    );
    assert.throws(
      () => upload.module.cloudinary.utils.api_sign_request(),
      /disabled in staging/
    );
    assert.equal(
      await upload.module.deleteImageFromCloudinary('synthetic'),
      false
    );
    assert.equal(
      (await upload.module.listAssetsInFolder('synthetic')).length,
      0
    );
    assert.equal(
      Object.values(upload.calls).reduce((sum, count) => sum + count, 0),
      0
    );
    for (const provider of ['resend', 'development', 'test']) {
      const mail = email({ ...env, EMAIL_PROVIDER: provider });
      assert.equal(
        (
          await mail.module.sendEmail({
            to: 'synthetic@example.invalid',
            text: 'Synthetic',
            subject: 'Synthetic',
          })
        ).success,
        false
      );
      assert.deepEqual(mail.calls, { resendInit: 0, local: 0 });
    }
    const notification = notifications(env);
    assert.ok(
      (await notification.module.sendNotification(notice)).every(
        result => !result.success
      )
    );
    assert.equal(
      (await notification.module.subscribeToPush('synthetic', {})).success,
      false
    );
    assert.equal(notification.module.VAPID_PUBLIC_KEY_CLIENT, undefined);
    assert.equal(
      Object.values(notification.calls).reduce((sum, count) => sum + count, 0),
      0
    );
    for (const route of [
      'app/api/seller/documents/upload/route.ts',
      'app/api/seller/onboarding/complete/route.ts',
    ]) {
      const identity = await identityRoute(route, env);
      assert.equal(identity.response.status, 403);
      assert.equal(
        identity.calls.body + identity.calls.auth,
        0,
        'Identity routes must deny before reading a body or profile'
      );
    }
    const page = await rendering({
      ...env,
      SENTRY_DSN: 'https://synthetic@server.example.invalid/1',
      NEXT_PUBLIC_SENTRY_DSN: 'https://synthetic@browser.example.invalid/1',
    });
    assert.equal(page.elementTypes.has('TelemetrySpeed'), false);
    assert.equal(page.elementTypes.has('TelemetryAnalytics'), false);
    assert.ok(
      page.resourceUrls.every(url => url.origin === renderingOrigin),
      'Staging renders no external resource URLs or connection hints'
    );
    const english = await rendering(env, 'en');
    for (const layout of [page, english]) {
      assert.ok(layout.banner >= 0 && layout.banner < layout.navbar);
      assert.equal(layout.metadata.robots.index, false);
      assert.ok(layout.noindex);
    }
    const index = load<{ default: () => unknown[] }>('app/sitemap.ts', env, {});
    assert.equal(index.default().length, 0);
    for (const part of ['products', 'shops', 'static']) {
      const segment = load<{ GET: () => Promise<Response> }>(
        `app/sitemap/${part}.xml/route.ts`,
        env,
        {
          'next/server': { NextResponse: Response },
          '@/lib/public-product': {},
          '@/lib/db': {},
        }
      );
      const response = await segment.GET();
      assert.equal(response.status, 404);
      assert.equal(await response.text(), '');
    }
    assert.equal(page.elementTypes.has('StructuredData'), false);
    assert.equal(page.metadata.robots.index, false);
    assert.equal(page.metadata.robots.follow, false);
    assert.equal(await page.robots.text(), 'User-agent: *\nDisallow: /');
    assert.equal(page.noindex, true);
    assert.equal(page.config.env.NEXT_PUBLIC_KK_STAGING, 'true');
    assert.equal(page.config.env.NEXT_PUBLIC_SENTRY_DSN, '');
    assert.equal(page.config.images.remotePatterns.length, 0);
    const headers = await page.config.headers();
    const csp = headers
      .flatMap(entry => entry.headers)
      .find(header => header.key === 'Content-Security-Policy')?.value;
    assert.ok(
      csp && !csp.includes('https://'),
      'Staging CSP permits no external image/telemetry destinations'
    );
    const assets = load<{
      CATEGORY_IMAGES: Record<string, string>;
      CATEGORY_IMAGE_FALLBACKS: Record<string, string>;
    }>('lib/assets.ts', env, {});
    assert.deepEqual(
      { ...assets.CATEGORY_IMAGES },
      {
        ceramics: '/categories/ceramics.webp',
        textiles: '/categories/textiles.webp',
        jewelry: '/categories/jewelry.webp',
        woodwork: '/categories/woodwork.webp',
        painting: '/categories/painting.webp',
      }
    );
    assert.ok(
      Object.values(assets.CATEGORY_IMAGE_FALLBACKS).every(
        image => image === '/kk-logo-original.png'
      )
    );
    for (const filename of [
      'instrumentation-client.ts',
      'sentry.server.config.ts',
      'sentry.edge.config.ts',
    ]) {
      let init = 0;
      load(
        filename,
        {
          ...env,
          NEXT_PUBLIC_KK_STAGING: page.config.env.NEXT_PUBLIC_KK_STAGING,
          SENTRY_DSN: 'https://synthetic@example.invalid/1',
          NEXT_PUBLIC_SENTRY_DSN: 'https://synthetic@example.invalid/1',
        },
        {
          '@sentry/nextjs': {
            init: () => {
              init++;
            },
          },
        }
      );
      assert.equal(
        init,
        0,
        `${filename} must not initialize a telemetry transport`
      );
    }
  }
  const normal: Env = {
    ...accidentalKeys,
    VERCEL_ENV: 'production',
    KK_DEPLOYMENT_MODE: 'production',
  };
  const upload = cloudinary(normal);
  await upload.module.uploadImageToCloudinary(Buffer.from('synthetic'));
  assert.equal(upload.calls.config, 1);
  assert.equal(upload.calls.upload, 1);
  assert.equal(
    await upload.module.deleteImageFromCloudinary('synthetic'),
    true
  );
  await upload.module.listAssetsInFolder('synthetic');
  assert.equal(upload.calls.resources, 2);
  normal.VERCEL_ENV = 'preview';
  await assert.rejects(
    upload.module.uploadImageToCloudinary(Buffer.from('synthetic')),
    /disabled in staging/
  );
  assert.equal(
    upload.calls.upload,
    1,
    'A previously initialized SDK cannot bypass a changed staging policy'
  );
  const normalPush = notifications({ ...accidentalKeys });
  assert.equal(
    (await normalPush.module.sendNotification(notice, ['push']))[0].success,
    true
  );
  assert.equal(normalPush.calls.push, 1);
  // These confirmations can arrive after shipment or delivery.
  for (const [locale, type, email, push] of [
    ['en', 'order_paid', /received your payment/, /was confirmed/],
    ['fa', 'order_paid', /پرداخت سفارش شما با موفقیت انجام شد/, /تأیید شد/],
    ['en', 'order_shipped', /order was shipped/, /order was shipped/],
    ['fa', 'order_shipped', /ارسال شد/, /ارسال شد/],
    ['en', 'order_delivered', /successfully delivered/, /delivered/],
    ['fa', 'order_delivered', /تحویل داده شده/, /تحویل داده شده/],
  ] as const) {
    const results = await normalPush.module.sendNotification(
      { ...notice, type, data: { ...notice.data, locale } },
      ['email', 'push'],
      { idempotencyKey: 'notification/synthetic-job' }
    );
    assert.ok(results.every(result => result.success));
    assert.match(normalPush.content.email, email);
    assert.match(normalPush.content.push, push);
    if (type === 'order_delivered')
      assert.doesNotMatch(
        normalPush.content.email + normalPush.content.push,
        /to your address|به نشانی|به آدرس/i
      );
    assert.equal(
      normalPush.content.idempotencyKey,
      'notification/synthetic-job'
    );
    assert.doesNotMatch(
      normalPush.content.email + normalPush.content.push,
      /being prepared|being processed|when your order ships|typically arrive|در حال پردازش|مطلع خواهید شد|روز کاری/i
    );
  }
  for (const [locale, text] of [
    ['en', 'Your review has been approved'],
    ['fa', 'نظر شما تأیید شد'],
  ] as const) {
    const results = await normalPush.module.sendNotification(
      { ...notice, type: 'review_approved', data: { locale } },
      ['email', 'push']
    );
    assert.ok(results.every(result => result.success));
    assert.equal(normalPush.content.push, text);
    assert.ok(normalPush.content.email.includes(text));
    assert.doesNotMatch(
      normalPush.content.email,
      /now live|Review Details|جزئیات نظر/
    );
  }
  const approval = await normalPush.module.sendNotification(
    {
      ...notice,
      type: 'review_approved',
      data: {
        locale: 'en',
        reviewTitle: `It's wonderful / <b>blue</b> & "green"`,
      },
    },
    ['email']
  );
  assert.ok(approval[0].success);
  assert.ok(
    normalPush.content.email.includes(
      'It&#x27;s wonderful &#x2F; &lt;b&gt;blue&lt;&#x2F;b&gt; &amp; &quot;green&quot;'
    )
  );
  assert.doesNotMatch(normalPush.content.email, /<b>blue|&amp;lt;/);
  const normalPage = await rendering({ ...accidentalKeys });
  assert.equal(normalPage.elementTypes.has('TelemetrySpeed'), true);
  assert.equal(normalPage.elementTypes.has('TelemetryAnalytics'), true);
  assert.ok(
    normalPage.resourceUrls.some(
      url => url.href === 'https://plausible.io/js/script.js'
    ),
    'Ordinary rendering retains the exact analytics script URL'
  );
  assert.deepEqual(
    new Set(
      normalPage.resourceUrls
        .filter(url => url.origin !== renderingOrigin)
        .map(url => url.origin)
    ),
    new Set(['https://plausible.io', 'https://res.cloudinary.com'])
  );
  assert.equal(normalPage.banner, -1);
  assert.ok(normalPage.elementTypes.has('StructuredData'));
  assert.equal(normalPage.metadata.robots.index, true);
  assert.equal(
    await normalPage.robots.text(),
    'User-agent: *\nAllow: /\nSitemap: https://www.kiarakraft.com/sitemap.xml'
  );
  assert.equal(normalPage.robots.headers.get('content-type'), 'text/plain');
  assert.equal(
    normalPage.robots.headers.get('cache-control'),
    'public, max-age=86400, s-maxage=86400'
  );
  assert.equal(normalPage.robots.headers.get('x-robots-tag'), 'noindex');
  assert.equal(normalPage.noindex, false);
  // Safari would block every stylesheet on http://127.0.0.1 with this rule, so
  // only the isolated local setup may leave it out.
  for (const [env, expected] of [
    [{}, true],
    [{ KK_ISOLATED: '1' }, false],
    [{ KK_ISOLATED: '1', VERCEL: '1' }, true],
  ] as const) {
    const { config } = await rendering({ ...accidentalKeys, ...env });
    const csp = (await config.headers())
      .flatMap(entry => entry.headers)
      .find(header => header.key === 'Content-Security-Policy')?.value;
    assert.equal(csp?.includes('upgrade-insecure-requests'), expected);
  }
  assert.equal(normalPage.config.env.NEXT_PUBLIC_KK_STAGING, 'false');
  assert.ok(normalPage.config.images.remotePatterns.length > 0);
  for (const filename of [
    'instrumentation-client.ts',
    'sentry.server.config.ts',
    'sentry.edge.config.ts',
  ]) {
    let init = 0;
    load(
      filename,
      { NEXT_PUBLIC_KK_STAGING: 'false' },
      {
        '@sentry/nextjs': {
          init: () => {
            init++;
          },
        },
      }
    );
    assert.equal(
      init,
      0,
      `${filename} requires a DSN in an ordinary deployment`
    );
  }

  console.log(
    '✓ Actual staging/preview provider, identity, telemetry and noindex boundaries passed; normal mocked behavior retained'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
