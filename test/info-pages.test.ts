import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createTranslator } from 'next-intl';
import Link from 'next/link';
import * as runtime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest, NextResponse } from 'next/server';
import {
  getRewrittenUrl,
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server';
import nextConfig from '../next.config.mjs';
import en from '../locales/en.json';
import fa from '../locales/fa.json';
import { loadRoute } from './helpers/load-route';
import { escapeHtml } from '../lib/input-sanitization';
import type { EmailMessage } from '../lib/email/adapter';
import { isValidFormEmail } from '../lib/valid-email';
import * as jsonInput from '../lib/json-input';
import type { PageProps } from '../components/InfoPage';

// JSON.stringify of each original namespace at ad70c82.
// The localized terms labels used to be hard-coded in JSX, outside these snapshots.
const baseline = {
  fa: {
    terms: '06a70e5e9c22afefa1b350ee6cfda575baf62bd7c796547ee8de953c6462745a',
    privacy: '1c024f8e8f04d624c190204a69b2ca9755ac4e45af116306d3fc5464a3821006',
    refunds: '3723e068191bf6987f3d53e2f3849c43c01af586461a82fbfbc5b0be2b9828fb',
    shipping:
      '84972c2098e2c763cb2b1ff57814650d026586be06c345a8df790700e08c1d88',
  },
  en: {
    terms: '85d708ad4aaba883c44fb16969686383728d6aef95996e0e8cc6c0f178a6ce1f',
    privacy: 'c9354fe57319f4cee12c64c0d9fe3a48477ff422423f0fb1c10964dbb2caf2d0',
    refunds: '1425be017e3206100bfea327e84116053ae9401263389185c94915b88cbc97a7',
    shipping:
      'c32e8202b1d14fb27d4dffaaaee8f806735857d27a6dd2d3dd0a63f0d0a81c91',
  },
};

function values(input: unknown): string[] {
  return typeof input === 'string'
    ? [input]
    : Object.values(input as object).flatMap(values);
}

for (const locale of ['fa', 'en'] as const) {
  const messages = { fa, en }[locale];
  const modules = {
    'react/jsx-runtime': runtime,
    'next/link': Link,
    'next-intl/server': {
      setRequestLocale: (lang: string) => assert.equal(lang, locale),
      getTranslations: ({ namespace }: { namespace: keyof typeof messages }) =>
        createTranslator({
          locale,
          messages,
          namespace,
          onError: error => {
            throw error;
          },
        }),
    },
  };
  const layout = loadRoute('components/InfoPage.tsx', modules);
  const render = async (path: string) => {
    const page = loadRoute<{
      default: (props: PageProps) => Promise<React.ReactElement>;
    }>(`app/[locale]/${path}/page.tsx`, {
      ...modules,
      '@/components/InfoPage': layout,
    });
    const html = renderToStaticMarkup(
      await page.default({ params: Promise.resolve({ locale }) })
    );
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    return html;
  };

  test(`${locale} help links stay in the current language`, async () => {
    const html = await render('help');
    assert.equal(html.match(/<h3\b/g)?.length, 10);
    for (const path of [
      'cart',
      'checkout',
      'legal/shipping',
      'account/orders',
      'account/wishlist',
      'legal/refunds',
      'forgot-password',
      'sell',
      'seller/products',
      'contact',
    ]) {
      assert.ok(html.includes(`href="/${locale}/${path}"`), path);
    }
  });

  for (const topic of ['terms', 'privacy', 'refunds', 'shipping'] as const) {
    test(`${locale} ${topic} preserves every published value and links each section`, async () => {
      const original = messages[topic];
      assert.equal(
        createHash('sha256').update(JSON.stringify(original)).digest('hex'),
        baseline[locale][topic]
      );
      const html = await render('legal/' + topic);
      const anchors = Array.from(html.matchAll(/href="#([^"]+)"/g), m => m[1]);
      assert.ok(anchors.length > 0);
      assert.deepEqual(
        anchors,
        Array.from(html.matchAll(/<h2 id="([^"]+)"/g), m => m[1])
      );
      assert.equal(new Set(anchors).size, anchors.length);
      const text = html
        .replace(/<nav\b[\s\S]*?<\/nav>/, '')
        .replace(/<[^>]+>/g, '\n')
        .replaceAll('&#x27;', "'")
        .replaceAll('&quot;', '"')
        .replaceAll('&amp;', '&');
      const other = {
        terms: [
          'legal@kiarakraft.com',
          ...(locale === 'fa'
            ? ['پلتفرم', 'کاربر', 'فروشنده', 'خریدار', 'محتوا']
            : ['Platform', 'User', 'Seller', 'Buyer', 'Content']),
        ],
        privacy: [
          'Sellers:',
          'Service Providers:',
          'Legal Authorities:',
          'Business Transfers:',
          'privacy@kiarakraft.com',
        ],
        refunds: ['refunds@kiarakraft.com'],
        shipping: [
          'shipping@kiarakraft.com',
          'track@kiarakraft.com',
          locale === 'fa' ? 'توجه:' : 'Note:',
          locale === 'fa' ? '+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹' : '+98 912 345 6789',
        ],
      }[topic];
      if (topic !== 'terms')
        other.push(locale === 'fa' ? '+۹۸ ۲۱ ۱۲۳۴ ۵۶۷۸' : '+98 21 1234 5678');
      if (topic === 'terms' || topic === 'privacy') {
        const format = new Intl.NumberFormat(locale);
        for (let i = 1; i <= (topic === 'terms' ? 10 : 9); i++)
          assert.ok(html.includes(`<span>${format.format(i)}. </span>`));
      }
      if (topic === 'privacy' || topic === 'shipping') {
        const date = locale === 'fa' ? '۱۸ اوت ۲۰۲۵' : 'August 18, 2025';
        assert.equal(text.split(date).length, 3);
        assert.equal(html.match(/datetime="2025-08-18"/gi)?.length, 2);
      }
      if (topic === 'shipping') {
        const prices =
          locale === 'fa'
            ? [
                '۵۰٬۰۰۰',
                '۳۰٬۰۰۰',
                '۲۰٬۰۰۰',
                '۱۵۰٬۰۰۰',
                '۲۵۰٬۰۰۰',
                '۳۰۰٬۰۰۰',
                '۳۵۰٬۰۰۰',
              ]
            : [
                '50,000',
                '30,000',
                '20,000',
                '150,000',
                '250,000',
                '300,000',
                '350,000',
              ];
        assert.deepEqual(
          Array.from(
            text.matchAll(/[0-9۰-۹]+[,٬][0-9۰-۹]+ (?:Toman|تومان)/g),
            m => m[0]
          ).filter(value => !value.startsWith('500,000')),
          prices.map(price => price + (locale === 'fa' ? ' تومان' : ' Toman'))
        );
      }
      const nodes = text.split('\n').map(node => node.trim());
      for (const value of [...values(original), ...other]) {
        const index = nodes.indexOf(value);
        assert.notEqual(index, -1, value);
        nodes.splice(index, 1);
      }
      if (locale === 'fa') assert.doesNotMatch(text, /[0-9]/);
    });
  }
}

test('contact validates both encodings, sends unmodified text once and never returns provider details', async () => {
  const sent: EmailMessage[] = [];
  let fault = 'none';
  let limited = false;
  const { POST } = loadRoute<{ POST: (req: NextRequest) => Promise<Response> }>(
    'app/api/contact/route.ts',
    {
      '@/lib/json-input': jsonInput,
      '@/lib/input-sanitization': { escapeHtml },
      '@/lib/valid-email': { isValidFormEmail },
      '@/lib/email': {
        sendEmail: async (message: EmailMessage) => {
          sent.push(message);
          if (fault === 'throw') throw new Error('PRIVATE PROVIDER TEXT');
          return fault === 'error'
            ? { success: false, error: 'PRIVATE PROVIDER TEXT' }
            : { success: true };
        },
      },
      '@/lib/rateLimit': {
        createRateLimiter: (options: object) => {
          assert.deepEqual(structuredClone(options), {
            windowMs: 600000,
            maxRequests: 5,
          });
        },
        withRateLimit:
          (_: unknown, handler: (req: Request) => Promise<Response>) =>
          (req: Request) =>
            limited
              ? Response.json(
                  { error: 'too many attempts' },
                  { status: 429, headers: { 'Retry-After': '42' } }
                )
              : handler(req),
      },
    },
    { globals: { Response } }
  );
  const contact = (body: string, type = 'application/json') =>
    POST(
      new NextRequest('http://127.0.0.1/api/contact', {
        method: 'POST',
        body,
        headers: { 'content-type': type },
      })
    );
  const input = {
    name: 'Sam & "Lee"',
    email: 'buyer@example.invalid',
    message: '  سلام\n"quote" <tag> & https://example.invalid/?a=b&x=y\n ',
  };
  const json = JSON.stringify(input);
  for (const response of [
    await contact(json),
    await contact(
      new URLSearchParams(input).toString(),
      'application/x-www-form-urlencoded'
    ),
  ]) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  }
  assert.equal(sent.length, 2);
  for (const mail of sent) {
    assert.equal(
      mail.text,
      `${input.name} <${input.email}>\n\n${input.message}`
    );
    assert.ok(mail.html?.includes(escapeHtml(input.message)));
    assert.ok(mail.html?.includes(escapeHtml(input.name)));
    assert.doesNotMatch(mail.html!, /<tag>/);
  }
  for (const email of [
    'buyer@example..com',
    'x'.repeat(244) + '@example.com',
  ]) {
    const response = await contact(JSON.stringify({ ...input, email }));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'INVALID_FIELDS',
      fields: ['email'],
    });
  }
  for (const invalid of [
    {},
    { name: 'a'.repeat(101), email: 'bad', message: 'x'.repeat(2001) },
    { name: ' ', email: null, message: '123456789' },
  ]) {
    const response = await contact(JSON.stringify(invalid));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'INVALID_FIELDS',
      fields: ['name', 'email', 'message'],
    });
  }
  assert.deepEqual(await (await contact('{')).json(), {
    error: 'INVALID_JSON',
  });
  assert.deepEqual(await (await contact(json, 'text/plain')).json(), {
    error: 'UNSUPPORTED_TYPE',
  });
  limited = true;
  const denied = await contact(json);
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('retry-after'), '42');
  assert.deepEqual(await denied.json(), { error: 'RATE_LIMITED' });
  assert.equal(sent.length, 2);
  limited = false;
  for (fault of ['error', 'throw']) {
    const response = await contact(json);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'SEND_FAILED' });
  }
});

test('unsupported locale prefixes cannot reach localized pages', async () => {
  for (const path of [
    '/example.com/legal/terms',
    '/example.com/contact',
    '/en/legal/terms',
    '/fa/contact',
    '/api/auth/session',
  ]) {
    const response = await unstable_getResponseFromNextConfig({
      url: 'http://127.0.0.1' + path,
      nextConfig: { rewrites: nextConfig.rewrites },
    });
    const target = getRewrittenUrl(response);
    if (path.startsWith('/example.com/')) {
      assert.equal(new URL(target!).pathname, '/fa/404', path);
    } else {
      assert.equal(target, null, path);
    }
  }
});

test('seller and admin paths require login and the correct role regardless of case', async () => {
  let role: string | undefined;
  const { default: proxy, config } = loadRoute<typeof import('../proxy')>(
    'proxy.ts',
    {
      'next-intl/middleware': () => () =>
        assert.fail('unexpected locale redirect'),
      'next/server': { NextResponse },
      '@/lib/auth-proxy': {
        auth: async () => (role ? { user: { role } } : null),
      },
      '@/lib/deployment-policy': { isDesignPreviewEnabled: () => false },
    },
    { globals: { Headers } }
  );
  for (const path of [
    '/en/nothing-here',
    '/en/legal/nothing',
    '/fa/legal/nothing',
  ]) {
    const response = await proxy(new NextRequest('http://127.0.0.1' + path));
    assert.equal(
      response.headers.get('x-middleware-request-x-kk-locale'),
      path.split('/')[1],
      path
    );
  }
  for (const section of ['seller', 'admin']) {
    const pages = readdirSync('app/[locale]/' + section, {
      recursive: true,
      encoding: 'utf8',
    }).filter(name => name.endsWith('page.tsx'));
    assert.ok(pages.length > 0);
    const routes = pages.map(page =>
      ('/' + page)
        .replace('/page.tsx', '')
        .replace('[id]', 'example')
        .replace('[queue]', 'reviews')
    );
    assert.ok(
      unstable_doesMiddlewareMatch({
        config,
        url: '/' + section.toUpperCase() + '/unknown.path',
      })
    );
    for (const locale of ['fa', 'en']) {
      for (const prefix of [
        `/${locale}/${section}`,
        `/${locale.toUpperCase()}/${section.toUpperCase()}`,
        `/${locale}/${section.toUpperCase()}`,
      ]) {
        assert.ok(
          unstable_doesMiddlewareMatch({
            config,
            url: prefix + '/unknown.path',
          }),
          prefix
        );
        for (const suffix of [...routes, '/nothing']) {
          const path = prefix + suffix;
          const url = () => new NextRequest('http://127.0.0.1' + path);
          role = undefined;
          const login = await proxy(url());
          assert.equal(login.status, 307, path);
          const redirect = new URL(login.headers.get('location')!);
          assert.equal(redirect.pathname, `/${locale}/auth/login`, path);
          assert.equal(redirect.searchParams.get('callbackUrl'), path);
          for (role of ['BUYER', section === 'seller' ? 'ADMIN' : 'SELLER']) {
            assert.equal((await proxy(url())).status, 403, path);
          }
          if (prefix === `/${locale}/${section}`) {
            role = section.toUpperCase();
            const response = await proxy(url());
            assert.equal(response.headers.get('x-middleware-next'), '1', path);
            assert.equal(
              response.headers.get('x-middleware-request-x-kk-locale'),
              locale,
              path
            );
          }
        }
      }
    }
  }
});
