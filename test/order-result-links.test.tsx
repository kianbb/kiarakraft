import { isStagingDeployment } from '../lib/deployment-policy';
import assert from 'node:assert/strict';
import Link from 'next/link';
import { CopyButton } from '../components/order/CopyButton';
import * as methods from '../lib/payments/methods';
import * as digits from '../lib/digits';
import { formatPrice } from '../lib/utils';
import OrderReceiptEmail from '../lib/email-templates/OrderReceiptEmail';
import { render as renderEmail } from '@react-email/render';
import { isValidFormEmail } from '../lib/valid-email';
import * as registry from '../lib/jobs/registry';
import { createTranslator } from 'next-intl';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as jsxRuntime from 'react/jsx-runtime';
import * as icons from 'lucide-react';
import { Button } from '../components/ui/button';
import { orderIdSchema } from '../lib/validation';
import { chooseLocale } from '../i18n/request';
import en from '../locales/en.json';
import fa from '../locales/fa.json';
import { loadRoute } from './helpers/load-route';

const orderId = 'syntheticorder';
type ResultPage = (props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ reason?: string; orderId?: string | string[] }>;
}) => Promise<React.ReactElement>;

const sample = {
  TRANSFER_ACCOUNT_HOLDER: 'نمونه / Sample account',
  TRANSFER_BANK: 'Sample bank',
  TRANSFER_CARD_NUMBER: '0000000000000018',
  TRANSFER_IBAN: 'IR220000000000000000000001',
};
const env: Record<string, string> = {};
const policy = { isStagingDeployment: () => isStagingDeployment(env) };
const warnings: unknown[][] = [];
const settings = loadRoute<typeof import('../lib/payments/transfer')>(
  'lib/payments/transfer.ts',
  {
    'server-only': {},
    '../digits': digits,
    '../deployment-policy': policy,
  },
  {
    env,
    console: { ...console, warn: (...args: unknown[]) => warnings.push(args) },
  }
);
const { transferAccount } = settings;
function configure(values: Partial<typeof sample>) {
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, values);
}

function checkSettings() {
  const {
    TRANSFER_ACCOUNT_HOLDER: holder,
    TRANSFER_BANK: bank,
    TRANSFER_CARD_NUMBER: card,
    TRANSFER_IBAN: iban,
  } = sample;
  assert.equal(transferAccount(), null);
  configure({
    ...sample,
    TRANSFER_CARD_NUMBER: '۰۰۰۰-۰۰۰۰ ۰۰۰۰ ۰۰۱۸',
    TRANSFER_IBAN: 'ir22 ' + iban.slice(4),
  });
  assert.deepEqual(structuredClone(transferAccount()), {
    holder,
    bank,
    card,
    iban,
  });
  configure({ TRANSFER_ACCOUNT_HOLDER: holder, TRANSFER_CARD_NUMBER: card });
  assert.equal(transferAccount()?.card, card);
  configure({ TRANSFER_ACCOUNT_HOLDER: holder, TRANSFER_IBAN: iban });
  assert.equal(transferAccount()?.iban, iban);
  assert.equal(warnings.length, 0);
  for (const invalid of [
    { TRANSFER_ACCOUNT_HOLDER: ' ' },
    { TRANSFER_CARD_NUMBER: '', TRANSFER_IBAN: '' },
    { TRANSFER_CARD_NUMBER: card.slice(1) },
    { TRANSFER_CARD_NUMBER: card.slice(0, -1) + '9' },
    { TRANSFER_CARD_NUMBER: '--' },
    { TRANSFER_IBAN: iban.slice(0, -1) + '2' },
    { TRANSFER_IBAN: iban.replace('IR', 'GB') },
    { TRANSFER_IBAN: iban.slice(1) },
  ]) {
    configure({ ...sample, ...invalid });
    const before: number = warnings.length;
    assert.equal(transferAccount(), null);
    assert.equal(warnings.length, before + 1);
    assert.deepEqual(warnings.at(-1), [
      'Invalid or incomplete transfer account settings',
    ]);
  }
}

async function main() {
  checkSettings();
  for (const [locale, messages] of [
    ['en', en],
    ['fa', fa],
  ] as const) {
    let userId: string | undefined = 'owner';
    let paymentStatus = 'PENDING';
    let orderStatus = 'PENDING';
    let gateway = 'OFFLINE';
    const redirectTo = new Error('Page redirected');
    let redirected: string | undefined;
    configure(sample);
    const savedOrder = () => ({
      id: orderId,
      userId: 'owner',
      status: orderStatus,
      totalToman: 150000,
      payment: {
        status: paymentStatus,
        gateway,
        updatedAt: new Date(),
        amountToman: 150000,
      },
      shipping: { method: 'STANDARD', priceToman: 50000 },
      items: [],
      returnable: [],
      products: [],
      address: {
        fullName: 'Buyer',
        phone: '000',
        line1: 'Street',
        city: 'City',
        province: 'Province',
        country: 'IR',
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const transferPanel = loadRoute('components/order/TransferPanel.tsx', {
      'react/jsx-runtime': jsxRuntime,
      '@/lib/payments/methods': methods,
      '@/lib/payments/transfer': settings,
      '@/lib/deployment-policy': policy,
      './CopyButton': { CopyButton },
      '@/lib/utils': { formatPrice },
      './TransferGuard': {
        TransferGuard: ({ children }: { children: React.ReactNode }) =>
          children,
      },
    });
    const dependencies = {
      '@/lib/deployment-policy': policy,
      '@/components/SameUser': {
        SameUser: ({ children }: { children: React.ReactNode }) => children,
      },
      '@/components/order/TransferPanel': transferPanel,
      '@/lib/payments/methods': methods,
      'react/jsx-runtime': jsxRuntime,
      'next/navigation': {
        redirect: (href: string) => {
          redirected = href;
          throw redirectTo;
        },
      },
      'next-intl/server': {
        getTranslations: ({ namespace }: { namespace: 'order' }) =>
          createTranslator({ locale, messages, namespace }),
      },
      'next/link': Link,
      '@/components/ui/button': { Button },
      '@/components/checkout/PurchaseSummary': {
        purchasePage: '',
        summaryPanel: '',
      },
      '@/components/order/OrderMeta': {
        OrderCode: ({ value }: { value: string }) => (
          <bdi dir="ltr">{value}</bdi>
        ),
      },
      '@/i18n/request': { chooseLocale },
      '@/lib/auth': { auth: async () => ({ user: { id: userId } }) },
      '@/lib/db': {
        prisma: {
          order: {
            findFirst: async ({
              where,
            }: {
              where: { id: string; userId: string };
            }) =>
              where.id === orderId && where.userId === 'owner'
                ? savedOrder()
                : null,
          },
        },
      },
      '@/lib/validation': { orderIdSchema },
      'lucide-react': icons,
    };
    const shared = loadRoute(
      'app/[locale]/order/OrderResult.tsx',
      dependencies
    );
    const page = (name: string) =>
      loadRoute<{ default: ResultPage }>(
        `app/[locale]/order/${name}/page.tsx`,
        { ...dependencies, '../OrderResult': shared }
      ).default;
    const failedPage = page('failed');
    const placedPage = page('placed');
    await assert.rejects(
      failedPage({
        params: Promise.resolve({ locale }),
        searchParams: Promise.resolve({ orderId, reason: 'manual' }),
      }),
      error => error === redirectTo
    );
    assert.equal(redirected, `/${locale}/order/placed?orderId=${orderId}`);
    const render = async (reason?: string, id: string | string[] = orderId) =>
      renderToStaticMarkup(
        await (reason === undefined ? placedPage : failedPage)({
          params: Promise.resolve({ locale }),
          searchParams: Promise.resolve({ orderId: id, reason }),
        })
      );

    const orderPage = loadRoute<
      typeof import('../app/[locale]/account/orders/[id]/page')
    >('app/[locale]/account/orders/[id]/page.tsx', {
      ...dependencies,
      '@/lib/buyer-order': {
        buyerOrder: async () => ({
          locale,
          userId,
          order: savedOrder(),
          ordersPath: '/orders',
        }),
      },
      '@/components/order/CopyButton': { CopyButton },
      '@/components/order/OrderMeta': {
        ...dependencies['@/components/order/OrderMeta'],
        OrderStatus: () => null,
        OrderDate: () => null,
        paymentStatusKey: () => 'pending',
      },
      '@/components/checkout/PurchaseSummary': {
        Totals: () => null,
        shippingLabels: { STANDARD: 'standardShipping' },
      },
      '@/components/ui/badge': { Badge: () => null },
      '@/lib/country': await import('../lib/country'),
      '@/lib/digits': digits,
      '@/lib/shipping': await import('../lib/shipping'),
      '@/lib/order-read': { buyerShippingTimeline: () => [] },
      '@/lib/persian-text': await import('../lib/persian-text'),
      '@/lib/utils': { formatPrice },
    });
    const renderDetail = async () =>
      renderToStaticMarkup(
        await orderPage.default({
          params: Promise.resolve({ locale, id: orderId }),
        })
      );
    const base = 'https://shop.example.invalid';
    const product = 'Private product title';
    let mail = '';
    const { sendTransferReceipt } = loadRoute<
      typeof import('../lib/jobs/transfer-receipt')
    >(
      'lib/jobs/transfer-receipt.tsx',
      {
        ...dependencies,
        '@/lib/email': {
          sendEmail: async ({
            to,
            subject,
            react,
          }: {
            to: string;
            subject: string;
            react: React.ReactElement;
          }) => {
            assert.equal(to, 'owner@example.invalid');
            mail = subject + '\n' + (await renderEmail(react));
            return { success: true };
          },
        },
        '@/lib/email-templates/OrderReceiptEmail': {
          default: OrderReceiptEmail,
          __esModule: true,
        },
        '@/lib/prisma': {
          prisma: {
            order: {
              findUnique: async ({
                where,
                select,
              }: {
                where: { id: string };
                select: Record<string, unknown>;
              }) => {
                assert.equal(where.id, orderId);
                assert.ok(!('items' in select));
                assert.ok(!('shipping' in select));
                return {
                  ...savedOrder(),
                  items: [
                    {
                      snapshotTitle: product,
                      snapshotTitleEn: product,
                      quantity: 1,
                      unitPriceToman: 100000,
                    },
                  ],
                  user: { email: 'owner@example.invalid' },
                };
              },
            },
          },
        },
        '@/lib/valid-email': { isValidFormEmail },
        './registry': registry,
      },
      { env }
    );
    const email = async () => {
      mail = '';
      await sendTransferReceipt(
        { event: 'order_transfer', channel: 'email', orderId, locale },
        'job',
        new AbortController().signal
      );
      return mail;
    };
    const receipt = `/${locale}/account/orders/${orderId}`;
    const cart = `/${locale}/cart`;
    const manual = await render();
    assert.match(manual, new RegExp(`<h1[^>]*>${messages.order.success}</h1>`));
    assert.ok(manual.includes(messages.order.paymentPendingManual));
    assert.ok(manual.includes(messages.order.offlinePaymentInstructions));
    assert.ok(manual.includes(`href="${receipt}"`));
    assert.ok(manual.includes(`href="/${locale}/explore"`));
    assert.ok(!manual.includes(`href="${cart}"`));
    assert.ok(!manual.includes(`href="/${locale}/checkout"`));

    let configuredMail;
    for (const configured of [true, false]) {
      configure(configured ? sample : {});
      env.PUBLIC_APP_BASE = base;
      const sent = await email();
      if (configured) configuredMail = sent;
      else assert.equal(sent, configuredMail);
      assert.ok(sent.includes(`lang="${locale}"`));
      assert.ok(sent.includes(messages.order.success));
      assert.ok(sent.includes(messages.order.orderNumber));
      assert.ok(sent.includes(`>${orderId}<`));
      assert.ok(sent.includes(formatPrice(150000, locale)));
      assert.ok(sent.includes(messages.order.paymentDetailsAfterSignIn));
      assert.ok(sent.includes(`href="${base}${receipt}"`));
      assert.ok(sent.includes(`>${messages.order.viewOrder}</a>`));
      for (const excluded of [
        ...Object.values(sample),
        product,
        messages.order.waitForAccount,
        messages.order.offlinePaymentInstructions,
        messages.order.paymentPendingManual,
        messages.order.copyCard,
        messages.order.copyIban,
        messages.checkout.standardShipping,
        locale === 'fa' ? '۵ تا ۷ روز کاری' : '5 to 7 working days',
      ])
        assert.ok(!sent.includes(excluded));
      for (const markup of [await render(), await renderDetail()]) {
        assert.ok(markup.includes(formatPrice(150000, locale)));
        assert.equal(
          markup.includes(messages.order.waitForAccount),
          !configured
        );
        assert.equal(
          markup.includes(messages.order.offlinePaymentInstructions),
          configured
        );
        for (const value of Object.values(sample))
          assert.equal(markup.includes(value), configured);
        for (const label of [messages.order.copyCard, messages.order.copyIban])
          assert.equal(markup.includes(label), configured);
      }
    }
    configure(sample);
    env.KK_DEPLOYMENT_MODE = 'staging';
    assert.equal(transferAccount(), null);
    for (const markup of [
      await render(),
      await renderDetail(),
      await render('verification_failed'),
    ]) {
      assert.ok(markup.includes(messages.order.previewPayment));
      for (const value of [
        ...Object.values(sample),
        messages.order.transferHeading,
        messages.order.waitForAccount,
        messages.order.paymentPendingManual,
      ])
        assert.ok(!markup.includes(value));
    }
    delete env.KK_DEPLOYMENT_MODE;
    for (const invalid of ['', 'not-an-origin', 'javascript:alert(1)']) {
      env.PUBLIC_APP_BASE = invalid;
      await assert.rejects(email(), registry.JobProviderFailure);
      assert.equal(mail, '');
    }
    env.PUBLIC_APP_BASE = base;
    const failed = await render('verification_failed');
    assert.ok(failed.includes(messages.order.paymentFailed));
    assert.ok(failed.includes(messages.order.paymentVerificationFailed));
    assert.ok(failed.includes(`href="${receipt}"`));
    assert.ok(!failed.includes(`href="${cart}"`));
    assert.ok(!failed.includes(`href="/${locale}/checkout"`));

    const missing = await render('payment_not_found', 'unknownOrder');
    assert.ok(!missing.includes(messages.order.viewOrder));
    assert.ok(missing.includes(`href="${cart}"`));

    const ambiguous = await render(undefined, [orderId, 'otherOrder']);
    const legacyAmbiguous = renderToStaticMarkup(
      await failedPage({
        params: Promise.resolve({ locale }),
        searchParams: Promise.resolve({
          orderId: [orderId, 'otherOrder'],
          reason: 'manual',
        }),
      })
    );
    const invalid = await render(undefined, '..');
    userId = 'anotherBuyer';
    const unowned = await render();
    userId = undefined;
    const visitor = await render();
    for (const markup of [
      ambiguous,
      legacyAmbiguous,
      invalid,
      unowned,
      visitor,
    ]) {
      assert.ok(!markup.includes(orderId));
      for (const value of Object.values(sample))
        assert.ok(!markup.includes(value));
      assert.ok(!markup.includes(messages.order.paymentPendingManual));
      assert.ok(markup.includes(`href="${cart}"`));
    }

    userId = 'owner';
    async function checkHidden() {
      assert.equal(await email(), '');
      const detail = await renderDetail();
      assert.ok(!detail.includes(messages.order.transferHeading));
      for (const value of Object.values(sample))
        assert.ok(!detail.includes(value));
    }
    paymentStatus = 'PAID';
    await checkHidden();
    await assert.rejects(render(), error => error === redirectTo);
    assert.equal(redirected, receipt);
    // A later confirmation outranks an old failure link.
    redirected = undefined;
    await assert.rejects(
      render('verification_failed'),
      error => error === redirectTo
    );
    assert.equal(redirected, receipt);
    paymentStatus = 'PENDING';
    // Staff never confirm a payment made through an online gateway.
    gateway = 'ZARINPAL';
    redirected = undefined;
    await assert.rejects(render(), error => error === redirectTo);
    assert.equal(redirected, receipt);
    gateway = 'OFFLINE';
    orderStatus = 'CANCELED';
    await checkHidden();
    redirected = undefined;
    await assert.rejects(render(), error => error === redirectTo);
    assert.equal(redirected, receipt);
  }

  console.log(
    'Order results preserve locale and use saved, buyer-owned payment data.'
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
