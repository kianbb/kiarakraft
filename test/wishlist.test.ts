import assert from 'node:assert/strict';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as intl from 'next-intl';
import Link from 'next/link';
import { Heart } from 'lucide-react';
import { z } from 'zod';
import { Notice } from '../components/checkout/PurchasePage';
import { Button } from '../components/ui/button';
import { chooseLocale } from '../i18n/request';
import { getApprovedProductRatings } from '../lib/product-ratings';
import { readWishlist } from '../lib/wishlist';
import en from '../locales/en.json';
import fa from '../locales/fa.json';
import { loadRoute } from './helpers/load-route';

async function run() {
  let fail = true;
  let failures = 0;
  const prisma = {
    async $transaction() {
      if (fail) {
        failures++;
        throw new Error('private database details');
      }
      return { rows: [], products: [] };
    },
  };
  const actions = loadRoute<typeof import('../lib/actions/wishlist')>(
    'lib/actions/wishlist.ts',
    {
      '@/lib/auth': { auth: async () => ({ user: { id: 'buyer' } }) },
      '@/lib/db': { prisma },
      '@/lib/wishlist': { readWishlist },
      '@/lib/orderStock': {},
      'next/navigation': { redirect: assert.fail },
      'next/cache': {},
      zod: { z },
    }
  );
  const shared = {
    'react/jsx-runtime': jsxRuntime,
    '@/components/ui/button': { Button },
    '@/lib/actions/wishlist': actions,
  };
  const wishlistActions = loadRoute(
    'app/[locale]/account/wishlist/WishlistActions.tsx',
    {
      ...shared,
      react: React,
      'next-intl': intl,
      '@/components/checkout/PurchasePage': { Notice },
    }
  );

  for (const [locale, messages] of [
    ['fa', fa],
    ['en', en],
  ] as const) {
    const { default: WishlistPage } = loadRoute<
      typeof import('../app/[locale]/account/wishlist/page')
    >('app/[locale]/account/wishlist/page.tsx', {
      ...shared,
      './WishlistActions': wishlistActions,
      'next/link': Link,
      'lucide-react': { Heart },
      'next-intl/server': {
        setRequestLocale() {},
        getTranslations: ({ namespace }: { namespace: 'wishlist' | 'cart' }) =>
          intl.createTranslator({ locale, messages, namespace }),
      },
      '@/i18n/request': { chooseLocale },
      '@/components/checkout/PurchaseSummary': { purchasePage: '' },
      '@/components/products/ProductCard': {},
      '@/components/SameUser': {
        SameUser: ({ children }: React.PropsWithChildren) => children,
      },
      '@/lib/db': { prisma },
      '@/lib/digits': {},
      '@/lib/persian-text': {},
      '@/lib/product-ratings': { getApprovedProductRatings },
    });
    const render = async () =>
      renderToStaticMarkup(
        jsxRuntime.jsx(intl.NextIntlClientProvider, {
          locale,
          messages,
          timeZone: 'Asia/Tehran',
          children: await WishlistPage({ params: Promise.resolve({ locale }) }),
        })
      );

    fail = true;
    const before = failures;
    const result = await actions.getUserWishlist(locale);
    assert.equal(result.userId, 'buyer');
    assert.equal(result.items, null);
    const failed = await render();
    assert.equal(failures, before + 2);
    assert.ok(failed.includes('role="alert"'));
    assert.ok(failed.includes(messages.wishlist.loadFailed));
    assert.ok(failed.includes(messages.cart.retry));
    assert.ok(!failed.includes(messages.wishlist.empty.title));
    assert.ok(!failed.includes('private database details'));

    fail = false;
    const empty = await render();
    assert.ok(empty.includes(messages.wishlist.empty.title));
    assert.ok(!empty.includes(messages.wishlist.loadFailed));
  }
  console.log(
    'Wishlist read failures and empty lists render separately in Persian and English.'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
