import assert from 'node:assert/strict';
import Link from 'next/link';
import { NextIntlClientProvider, useLocale, useTranslations } from 'next-intl';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as jsxRuntime from 'react/jsx-runtime';
import * as icons from 'lucide-react';
import { Button } from '../components/ui/button';
import en from '../locales/en.json';
import fa from '../locales/fa.json';
import { loadRoute } from './helpers/load-route';

const orderId = 'syntheticorder';

for (const [locale, messages] of [
  ['en', en],
  ['fa', fa],
] as const) {
  const searchParams = new URLSearchParams({ orderId, reason: 'manual' });
  const { default: OrderFailedPage } = loadRoute<{
    default: React.ComponentType;
  }>('app/[locale]/order/failed/page.tsx', {
    react: React,
    'react/jsx-runtime': jsxRuntime,
    'next/navigation': { useSearchParams: () => searchParams },
    'next-intl': { useLocale, useTranslations },
    'next/link': Link,
    '@/components/ui/button': { Button },
    'lucide-react': icons,
  });
  const render = () =>
    renderToStaticMarkup(
      <NextIntlClientProvider
        locale={locale}
        messages={messages}
        timeZone="UTC"
      >
        <OrderFailedPage />
      </NextIntlClientProvider>
    );

  const pending = render();
  const viewOrderUrl = `/${locale}/order/${orderId}`;
  assert.match(
    pending,
    new RegExp(
      `<a\\b[^>]*href="${viewOrderUrl}"[^>]*>${messages.order.viewOrder}</a>`
    ),
    `The ${locale} pending result must link directly to the localized receipt`
  );
  assert.ok(pending.includes(`href="/${locale}/explore"`));
  assert.ok(!pending.includes(`href="/${locale}/checkout"`));

  searchParams.set('reason', 'payment_not_found');
  const missing = render();
  assert.ok(!missing.includes(viewOrderUrl));
  assert.ok(!missing.includes(messages.order.viewOrder));
  assert.ok(missing.includes(`href="/${locale}/checkout"`));
}

console.log(
  'Order result links preserve Persian and English and respect payment state.'
);
