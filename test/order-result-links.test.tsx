import assert from 'node:assert/strict';
import Link from 'next/link';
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

async function main() {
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
    const dependencies = {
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
                ? {
                    id: orderId,
                    status: orderStatus,
                    payment: { status: paymentStatus, gateway },
                  }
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
    for (const markup of [ambiguous, legacyAmbiguous, invalid, unowned]) {
      assert.ok(!markup.includes(orderId));
      assert.ok(!markup.includes(messages.order.paymentPendingManual));
      assert.ok(markup.includes(`href="${cart}"`));
    }

    userId = 'owner';
    paymentStatus = 'PAID';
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
