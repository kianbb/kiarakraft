import * as account from '../components/auth/AccountForm';
import * as React from 'react';
import * as forms from 'react-hook-form';
import * as intl from 'next-intl';
import AccessForm from '../components/auth/AccessForm';
import { SampleMark } from '../components/products/SampleMark';
import { registrationMode } from '../lib/invites';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createElement } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { ShippingMethodSelector } from '../components/checkout/ShippingMethodSelector';
import { ShippingOptions } from '../components/checkout/ShippingOptions';
import * as methods from '../lib/payments/methods';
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

// JSON.stringify snapshots from ad70c82, with terms and shipping updated
// for transfer and delivery changes. The preview removes retired contact fields
// and adds the phone label in terms. All other legal values stay pinned.
// The localized terms labels used to be hard-coded in JSX, outside these snapshots.
const baseline = {
  fa: {
    terms: '71d3c34f0480a0625e6b98e7bb64c8e33fd946814e50a5fdef434302b4b1f053',
    privacy: '04e199b7a63377002dfa5bf65839664b064003997e2f96d6a0a29af7786a2a3a',
    refunds: '3723e068191bf6987f3d53e2f3849c43c01af586461a82fbfbc5b0be2b9828fb',
    shipping:
      '8e384e267288ac82b39e10edea4d57dba838f8e4f54282c74d73f3f50f990a83',
  },
  en: {
    terms: 'b3f8d278effcdffef3372f7116db7e88c8f79ee8b6a4380d7f45a5ae5150848a',
    privacy: '9b2e534c18497322f723bcb9d750987b91da256f8f49379242e8be0afc97c734',
    refunds: '1425be017e3206100bfea327e84116053ae9401263389185c94915b88cbc97a7',
    shipping:
      '2ec2a89bf618d7b2baf51ab55dd2774fb0ee5651ce7bd36fd75cdf03028eded9',
  },
};

function values(input: unknown): string[] {
  return typeof input === 'string'
    ? [input]
    : Object.values(input as object).flatMap(values);
}

test('an invite arriving after mount only changes the code and clears the fragment', () => {
  const location = new URL(
    'https://example.invalid/fa/auth/register?role=seller#invite=initial-code'
  );
  const state = { page: 1 };
  const window = Object.assign(new EventTarget(), {
    location,
    history: {
      state,
      replaceState(data: unknown, _: string, url: string) {
        assert.equal(data, state);
        location.href = new URL(url, location).href;
      },
    },
  });
  let cleanup: (() => void) | undefined;
  let form: forms.UseFormReturn<account.AccountValues>;
  const { default: Signup } = loadRoute<
    typeof import('../components/auth/AccessForm')
  >(
    'components/auth/AccessForm.tsx',
    {
      react: {
        ...React,
        useEffect: (effect: () => typeof cleanup) => {
          cleanup = effect();
        },
      },
      'react/jsx-runtime': runtime,
      'next/link': Link,
      'next-auth/react': {},
      'next-intl': intl,
      'react-hook-form': {
        ...forms,
        useForm: (options: forms.UseFormProps<account.AccountValues>) =>
          (form = forms.useForm<account.AccountValues>(options)),
      },
      '@/lib/use-hydrated': { useHydrated: () => false },
      '@/lib/return-path': {},
      './AccountForm': account,
    },
    { globals: { window } }
  );
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: 'fa',
      messages: fa,
      timeZone: 'UTC',
      children: createElement(Signup, {
        mode: 'register',
        registration: 'invite',
        seller: true,
      }),
    })
  );
  assert.equal(form!.getValues('inviteCode'), 'initial-code');
  assert.equal(location.hash, '');
  form!.setValue('name', 'Synthetic maker');
  form!.setValue('shopName', 'Draft shop');
  form!.setValue('email', 'maker@example.invalid');
  const draft = form!.getValues();
  assert.equal(draft.shopName, 'Draft shop');
  location.hash = '#invite=next%2Bcode%21';
  window.dispatchEvent(new Event('hashchange'));
  assert.equal(
    location.href,
    'https://example.invalid/fa/auth/register?role=seller'
  );
  assert.deepEqual(form!.getValues(), { ...draft, inviteCode: 'next+code!' });
  cleanup!();
  location.hash = '#invite=after-unmount';
  window.dispatchEvent(new Event('hashchange'));
  assert.equal(location.hash, '#invite=after-unmount');
});

for (const locale of ['fa', 'en'] as const) {
  const messages = { fa, en }[locale];
  test(`${locale} signup and sample labels follow the preview settings`, context => {
    const renderClient = (children: React.ReactNode) =>
      renderToStaticMarkup(
        createElement(NextIntlClientProvider, {
          locale,
          messages,
          timeZone: 'UTC',
          children,
        })
      );
    const signup = (env: Record<string, string>) =>
      renderClient(
        createElement(AccessForm, {
          mode: 'register',
          registration: registrationMode(env),
        })
      );
    const preview = { KK_DEPLOYMENT_MODE: 'staging' };
    const closed = signup(preview);
    assert.doesNotMatch(closed, /<form/);
    assert.ok(closed.includes(messages.auth.registrationClosed));
    const open = signup({});
    assert.match(open, /<form/);
    assert.doesNotMatch(open, /name="inviteCode"/);
    const invited = signup({
      ...preview,
      KK_INVITE_CODES: 'only-on-the-server',
    });
    assert.match(invited, /name="inviteCode"/);
    assert.ok(invited.includes(messages.auth.inviteHelp));
    assert.doesNotMatch(invited, /only-on-the-server/);
    const original = process.env.NEXT_PUBLIC_KK_STAGING;
    context.after(() => {
      if (original === undefined) delete process.env.NEXT_PUBLIC_KK_STAGING;
      else process.env.NEXT_PUBLIC_KK_STAGING = original;
    });
    process.env.NEXT_PUBLIC_KK_STAGING = 'true';
    assert.ok(
      renderClient(createElement(SampleMark)).includes(messages.product.sample)
    );
    process.env.NEXT_PUBLIC_KK_STAGING = 'false';
    assert.equal(renderClient(createElement(SampleMark)), '');
  });
  test(`${locale} delivery numbers come from the rate table`, async () => {
    // Maker preparation, returns and payment processing have distinct timelines.
    const exceptions = new Set([
      'shipping.readyMadeDays',
      'shipping.customOrdersDays',
      'shipping.bulkOrdersDays',
      'refunds.reviewPeriod',
      'refunds.decisionPeriod',
      'refunds.processingPeriod',
      'refunds.waitDescription',
      'terms.paymentTerms.processing.content',
      'privacy.contact.responseTimeValue',
    ]);
    function scan(node: unknown, path: string) {
      if (typeof node === 'object' && node) {
        for (const [key, value] of Object.entries(node))
          scan(value, path ? path + '.' + key : key);
      } else if (typeof node === 'string' && !exceptions.has(path)) {
        assert.doesNotMatch(
          node,
          /\p{Nd}\s*(?:[-– ]?(?:business|working)\s*)?(?:days?\b|روز|TMN|toman|تومان)|(?:next|same)[- ]day|همان روز|روز بعد/iu,
          path
        );
        if (/(?:shipping|delivery|pickup|express|standard)/i.test(path)) {
          assert.doesNotMatch(node, /\p{Nd}[,٬،]?\p{Nd}{3}/u, path);
        }
      }
    }
    scan(messages, '');
    const checkout = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: 'UTC',
        children: createElement(ShippingMethodSelector, {
          prices: {},
          selectedMethod: null,
          onMethodSelect: () => {},
        }),
      })
    );
    const delivery = await render('legal/shipping');
    const rates =
      locale === 'fa'
        ? [
            '۵۰٬۰۰۰ تومان',
            '۵ تا ۷ روز کاری',
            '۱۲۰٬۰۰۰ تومان',
            '۲ تا ۳ روز کاری',
          ]
        : [
            '50,000 TMN',
            '5 to 7 working days',
            '120,000 TMN',
            '2 to 3 working days',
          ];
    for (const text of [
      ...rates,
      messages.checkout.pickup,
      messages.checkout.free,
    ]) {
      assert.ok(checkout.includes(text), text);
      assert.ok(delivery.includes(text), text);
    }
  });

  let staging = false;
  const support: { email?: string; phone?: string } = {};
  const modules = {
    '@/lib/public-contact': { publicContact: () => support },
    '@/lib/deployment-policy': { isStagingDeployment: () => staging },
    '@/components/contact/ContactForm': () => createElement('form'),
    'react/jsx-runtime': runtime,
    'next/link': Link,
    'next-intl/server': {
      setRequestLocale: (lang: string) => assert.equal(lang, locale),
      getTranslations: ({
        locale: requested,
        namespace,
      }: {
        locale: string;
        namespace: keyof typeof messages;
      }) => {
        assert.equal(requested, locale);
        return createTranslator({
          locale,
          messages,
          namespace,
          onError: error => {
            throw error;
          },
        });
      },
    },
  };
  const layout = loadRoute('components/InfoPage.tsx', modules);
  const render = async (path: string) => {
    const page = loadRoute<{
      default: (props: PageProps) => Promise<React.ReactElement>;
    }>(`app/[locale]/${path}/page.tsx`, {
      ...modules,
      '@/components/InfoPage': layout,
      '@/components/auth/AccountForm': account,
      '@/components/auth/RecoveryForm': () =>
        assert.fail('Recovery is disabled in preview'),
      '@/lib/payments/methods': methods,
      '@/components/checkout/ShippingOptions': { ShippingOptions },
    });
    const html = renderToStaticMarkup(
      await page.default({ params: Promise.resolve({ locale }) })
    );
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    return html;
  };

  test(`${locale} preview recovery uses the route locale`, async () => {
    staging = true;
    try {
      const html = await render('forgot-password');
      assert.ok(html.includes(messages.auth.forgotPassword));
      assert.ok(html.includes(messages.auth.previewRecovery));
    } finally {
      staging = false;
    }
  });

  test(`${locale} help links stay in the current language`, async () => {
    const html = await render('help');
    assert.ok(html.includes(messages.checkout.bankTransfer));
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

  test(`${locale} contact and help reflect configured support and unavailable providers`, async () => {
    delete support.email;
    delete support.phone;
    const empty = await render('contact');
    assert.ok(empty.includes(messages.contact.supportOpens));
    assert.doesNotMatch(empty, /<form|mailto:/);
    support.email = 'desk@example.invalid';
    assert.match(await render('contact'), /<form/);
    support.phone = '+00 555';
    staging = true;
    const contact = await render('contact');
    assert.doesNotMatch(contact, /<form/);
    assert.ok(contact.includes(messages.contact.previewForm));
    const help = await render('help');
    for (const text of Object.values(messages.help.preview))
      assert.ok(help.includes(text));
    for (const html of [help, contact]) {
      assert.ok(html.includes(support.email));
      assert.ok(html.includes(support.phone));
    }
    staging = false;
  });

  for (const topic of ['terms', 'privacy', 'refunds', 'shipping'] as const) {
    test(`${locale} ${topic} preserves every published value and links each section`, async () => {
      const original = messages[topic];
      assert.equal(
        createHash('sha256').update(JSON.stringify(original)).digest('hex'),
        baseline[locale][topic]
      );
      delete support.email;
      delete support.phone;
      const fallback = await render('legal/' + topic);
      assert.ok(fallback.includes(`href="/${locale}/contact"`));
      assert.doesNotMatch(fallback, /@kiarakraft|۱۲۳۴|1234|۹۱۲|912/);
      support.phone = locale === 'fa' ? '+۰۰ ۵۵۵' : '+00 555';
      const phoneOnly = await render('legal/' + topic);
      assert.ok(phoneOnly.includes(support.phone));
      assert.ok(phoneOnly.includes(`href="/${locale}/contact"`));
      support.email = 'support@example.invalid';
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
      const other: string[] = {
        terms: [
          ...(locale === 'fa'
            ? ['پلتفرم', 'کاربر', 'فروشنده', 'خریدار', 'محتوا']
            : ['Platform', 'User', 'Seller', 'Buyer', 'Content']),
        ],
        privacy: [
          'Sellers:',
          'Service Providers:',
          'Legal Authorities:',
          'Business Transfers:',
        ],
        refunds: [],
        shipping: [
          messages.checkout.standardShipping,
          messages.checkout.expressShipping,
          messages.checkout.pickup,
          messages.checkout.free,
          messages.checkout.pickupDesc,
          locale === 'fa' ? '۵ تا ۷ روز کاری' : '5 to 7 working days',
          locale === 'fa' ? '۲ تا ۳ روز کاری' : '2 to 3 working days',
        ],
      }[topic];
      other.push(support.email, support.phone);
      if (topic === 'terms' || topic === 'privacy') {
        const format = new Intl.NumberFormat(locale);
        for (let i = 1; i <= (topic === 'terms' ? 10 : 9); i++)
          assert.ok(html.includes(`<span>${format.format(i)}. </span>`));
      }
      if (topic === 'privacy' || topic === 'shipping') {
        const date = locale === 'fa' ? '۱۸ اوت ۲۰۲۵' : 'August 18, 2025';
        const occurrences = topic === 'shipping' ? 1 : 2;
        assert.equal(text.split(date).length, 1 + occurrences);
        assert.equal(
          html.match(/datetime="2025-08-18"/gi)?.length,
          occurrences
        );
      }
      if (topic === 'terms' || topic === 'shipping') {
        assert.equal(html.match(/datetime="2027-01-02"/gi)?.length, 1);
        assert.ok(
          text.includes(locale === 'fa' ? '۲ ژانویهٔ ۲۰۲۷' : 'January 2, 2027')
        );
      }
      if (topic === 'shipping') {
        assert.deepEqual(
          text.match(/[0-9۰-۹]+[,٬][0-9۰-۹]+ (?:Toman|TMN|تومان)/g),
          locale === 'fa'
            ? ['۵۰٬۰۰۰ تومان', '۱۲۰٬۰۰۰ تومان']
            : ['50,000 TMN', '120,000 TMN']
        );
        assert.doesNotMatch(
          text,
          /SMS|پیامک|next-day|economy delivery|ارسال اقتصادی/i
        );
      }
      const nodes = text.split('\n').map(node => node.trim());
      for (const value of [...values(original), ...other]) {
        const index = nodes.indexOf(
          value.replace(
            '{method}',
            messages.checkout.bankTransfer.toLocaleLowerCase(locale)
          )
        );
        assert.notEqual(index, -1, value);
        nodes.splice(index, 1);
      }
      if (locale === 'fa') assert.doesNotMatch(text, /[0-9]/);
    });
  }
}

test('public contact settings are optional and structured data uses only configured fields', () => {
  const env: Record<string, string> = {};
  const { contactPoint, publicContact } = loadRoute<
    typeof import('../lib/public-contact')
  >(
    'lib/public-contact.ts',
    { './valid-email': { isValidFormEmail } },
    { env }
  );
  assert.equal(contactPoint(), undefined);
  env.CONTACT_RECIPIENT = ' desk@example.invalid ';
  assert.equal(contactPoint()?.email, 'desk@example.invalid');
  assert.equal(contactPoint()?.telephone, undefined);
  env.CONTACT_PHONE = '+۰۰ ۵۵۵';
  assert.equal(contactPoint()?.telephone, env.CONTACT_PHONE);
  env.CONTACT_RECIPIENT = 'bad';
  assert.equal(publicContact().email, undefined);
  assert.equal(contactPoint()?.telephone, env.CONTACT_PHONE);
});

test('contact validates both encodings, sends unmodified text once and never returns provider details', async () => {
  let staging = false;
  let recipient = 'support@example.invalid';
  const sent: EmailMessage[] = [];
  let fault = 'none';
  let limited = false;
  const { POST } = loadRoute<{ POST: (req: NextRequest) => Promise<Response> }>(
    'app/api/contact/route.ts',
    {
      '@/lib/public-contact': { publicContact: () => ({ email: recipient }) },
      '@/lib/deployment-policy': { isStagingDeployment: () => staging },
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
  staging = true;
  assert.equal((await contact(json)).status, 503);
  staging = false;
  recipient = '';
  assert.equal((await contact(json)).status, 503);
  assert.equal(sent.length, 0);
  recipient = 'support@example.invalid';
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
    assert.equal(mail.to, recipient);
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
