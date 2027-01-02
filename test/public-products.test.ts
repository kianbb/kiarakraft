import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import en from '../locales/en.json';
import fa from '../locales/fa.json';
import { NextRequest } from 'next/server';
import { loadRoute } from './helpers/load-route';
import * as persianText from '../lib/persian-text';
import { prisma } from '../lib/prisma';
import { ProductJsonLd } from '../components/seo/JsonLd';
import { GET as listProducts } from '../app/api/products/route';
import { GET as getProduct } from '../app/api/products/[id]/route';
import {
  isPublicProduct,
  publicProductSelect,
  publicProductWhere,
  toPublicProduct,
} from '../lib/public-product';

const privateValue = 'PRIVATE_VERIFICATION_SENTINEL';
const fixture = {
  id: 'product-one',
  sellerId: 'seller-one',
  categoryId: null,
  title: 'سفال',
  slug: 'pottery',
  description: 'دست‌ساز',
  priceToman: 1200,
  stock: 2,
  active: true,
  isTest: false,
  eligibilityStatus: 'APPROVED',
  eligibilityReasons: privateValue,
  eligibilityConfidence: 80,
  ratingAvg: 0,
  ratingCount: 0,
  tags: [],
  attributes: [{ key: 'MATERIAL', value: 'گل رس' }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
  seller: {
    id: 'seller-one',
    handle: 'potter',
    shopName: 'Potter',
    displayName: 'Public Potter',
    verified: true,
    bio: null,
    region: null,
    avatarUrl: null,
    userId: privateValue,
    user: { name: privateValue },
    phone: privateValue,
    address: privateValue,
    nationalIdHash: privateValue,
    docsFolder: privateValue,
    verificationNotes: privateValue,
    refusedAt: privateValue,
    verifiedBy: privateValue,
  },
  category: null,
  images: [
    {
      id: 'image-one',
      productId: 'product-one',
      url: '/pottery.jpg',
      alt: null,
      sortOrder: 0,
    },
  ],
  translations: [
    {
      locale: 'en',
      title: 'Pottery',
      description: 'Handmade',
      sourceHash: privateValue,
    },
  ],
};

// Model Prisma selection without ever invoking a database. Unexpected include/full-row
// queries are rejected so a regression cannot silently expose private fixture columns.
function project(row: unknown, selection: Record<string, unknown>): unknown {
  if (row === null) return null;
  if (Array.isArray(row)) return row.map(item => project(item, selection));
  return Object.fromEntries(
    Object.entries(selection).map(([key, value]) => {
      const field = (row as Record<string, unknown>)[key];
      return [
        key,
        value === true
          ? field
          : project(
              field,
              (value as { select: Record<string, unknown> }).select
            ),
      ];
    })
  );
}

async function checkSavedTranslations() {
  let translations = fixture.translations;
  let calls = 0;
  let rendered: { title: string; description: string } | undefined;
  const page = loadRoute<
    typeof import('../app/[locale]/(public)/product/[slug]/page')
  >('app/[locale]/(public)/product/[slug]/page.tsx', {
    'react/jsx-runtime': {
      jsx(type: unknown, props: { product: typeof rendered }) {
        if (type === ProductJsonLd) rendered = props.product;
      },
      jsxs() {},
    },
    'next/navigation': {},
    'next/link': {},
    'lucide-react': {},
    'next-intl/server': {
      setRequestLocale() {},
      getTranslations: () =>
        Object.assign((key: string) => key, { has: () => true }),
    },
    '@/lib/db': {
      db: {
        $transaction(
          read: (tx: unknown) => unknown,
          options: { isolationLevel: string }
        ) {
          assert.equal(options.isolationLevel, 'RepeatableRead');
          return read(this);
        },
        product: {
          findFirst: ({ select }: { select: typeof publicProductSelect }) =>
            project(
              {
                ...fixture,
                categoryId: 'ceramics-one',
                category: {
                  id: 'ceramics-one',
                  name: 'Ceramics',
                  slug: 'ceramics',
                },
                translations,
              },
              select
            ),
          findMany: (
            query: import('@prisma/client').Prisma.ProductFindManyArgs
          ) => {
            assert.equal(query.where?.categoryId, 'ceramics-one');
            assert.equal((query.where?.id as { not: string }).not, fixture.id);
            assert.equal(query.where?.active, true);
            assert.equal(query.where?.isTest, false);
            assert.equal(query.where?.eligibilityStatus, 'APPROVED');
            assert.equal(query.take, 4);
            assert.ok(query.select && !query.include);
            return [];
          },
        },
        review: {
          findMany: (
            query: import('@prisma/client').Prisma.ReviewFindManyArgs
          ) => {
            assert.equal(query.where?.productId, fixture.id);
            assert.equal(query.where?.status, 'APPROVED');
            assert.equal(query.take, 5);
            assert.equal(
              JSON.stringify(query.orderBy),
              '[{"createdAt":"desc"},{"id":"desc"}]'
            );
            assert.equal(
              JSON.stringify(query.select),
              '{"rating":true,"title":true,"body":true,"createdAt":true}'
            );
            assert.equal(query.include, undefined);
            return [];
          },
        },
      },
    },
    '@/lib/public-product': { publicProductSelect, publicProductWhere },
    '@/lib/persian-text': persianText,
    '@/lib/product-ratings': { getApprovedProductRatings: () => new Map() },
    '@/lib/translator': {
      savedTranslationsOnly: true,
      translateProductFields() {
        calls++;
      },
    },
    '@/components/seo/JsonLd': { ProductJsonLd },
    '@/components/ui/badge': {},
    '@/components/ui/verified-badge': {},
    '@/components/products/ProductGallery': {},
    '@/components/products/ProductFacts': {},
    '@/components/products/ProductCard': {},
    '@/components/products/SampleMark': {},
    '@/components/products/ProductRating': {},
    '@/components/products/RatingStars': {},
    '@/components/products/AddToCartButton': {},
    '@/components/ui/price-with-fx': {},
    '@/components/wishlist/WishlistButton': {},
    '@/components/analytics/ProductViewTracker': {},
    '@/components/analytics/FirstPartyProductView': {},
    '@/components/checkout/ShippingOptions':
      await import('../components/checkout/ShippingOptions'),
    '@/lib/return-eligibility': await import('../lib/return-eligibility'),
  });
  const props = {
    params: Promise.resolve({ locale: 'en' as const, slug: fixture.slug }),
  };
  translations = [
    {
      ...fixture.translations[0],
      title: 'Saved bowl',
      description: 'Handmade سفال bowl',
    },
  ];
  await page.default(props);
  const metadata = await page.generateMetadata(props);
  assert.equal(rendered?.title, translations[0].title);
  assert.equal(rendered?.description, translations[0].description);
  assert.equal(metadata.title, translations[0].title);
  assert.equal(metadata.description, translations[0].description);

  // An old saved row can hold a Persian title beside an English description.
  translations = [{ ...translations[0], title: 'کاسه سفالی' }];
  await page.default(props);
  assert.equal(rendered?.title, 'Pottery');
  assert.equal(rendered?.description, 'Handmade سفال bowl');
  translations = [{ ...translations[0], description: 'کاسه سفالی دست‌ساز' }];
  await page.default(props);
  assert.equal(rendered?.description, '');
  const untranslated = await page.generateMetadata(props);
  assert.equal(untranslated.description, 'hero.description');

  translations = [];
  await page.default(props);
  const fallback = await page.generateMetadata(props);
  assert.equal(rendered?.title, 'Pottery');
  assert.equal(rendered?.description, '');
  assert.equal(fallback.title, fixture.title);
  assert.equal(fallback.description, 'hero.description');
  assert.equal(calls, 0, 'No translation during page or metadata rendering');
}

async function checkProductFacts() {
  for (const [locale, { productFacts: labels }] of Object.entries({ fa, en })) {
    const { ProductFacts } = loadRoute<
      typeof import('../components/products/ProductFacts')
    >('components/products/ProductFacts.tsx', {
      'react/jsx-runtime': await import('react/jsx-runtime'),
      'next-intl/server': {
        getTranslations: () => (key: keyof typeof labels) => labels[key],
      },
      '@/lib/persian-text': persianText,
      '@/lib/product-fields': await import('../lib/product-fields'),
    });
    assert.equal(await ProductFacts({ locale, attributes: [] }), null);
    const html = renderToStaticMarkup(
      await ProductFacts({
        locale,
        attributes: [
          { key: 'CARE', value: 'Hand wash' },
          { key: 'MATERIAL', value: 'گل رس' },
        ],
      })
    );
    assert.ok(html.includes(labels.heading));
    assert.ok(html.includes('<dl'));
    assert.deepEqual(
      [...html.matchAll(/<dt[^>]*>(.*?)<\/dt>/g)].map(match => match[1]),
      [labels.material, labels.care]
    );
    assert.match(html, /<dd[^>]*dir="auto"[^>]*>گل رس<\/dd>/);
    if (locale === 'en') assert.match(html, /lang="fa">گل رس/);
    else assert.match(html, /lang="en">Hand wash/);
  }
}

async function run() {
  await checkProductFacts();
  await checkSavedTranslations();
  const dto = toPublicProduct(fixture, 'en');
  assert.equal(dto.title, 'Pottery');
  assert.equal(dto.seller.handle, 'potter');
  for (const locale of ['fa', 'en']) {
    const { data } = ProductJsonLd({
      locale,
      product: {
        ...toPublicProduct(fixture, locale),
        images: fixture.images.map(({ url }) => ({ url })),
      },
    }).props;
    assert.equal(data.brand.name, 'Public Potter');
    assert.equal(data.offers.seller.name, 'Public Potter');
    assert.ok(!JSON.stringify(data).includes(privateValue));
  }
  assert.equal(
    JSON.stringify(dto).includes(privateValue),
    false,
    'DTO must reject wider private rows'
  );
  assert.equal(
    JSON.stringify(project(fixture, publicProductSelect)).includes(
      privateValue
    ),
    false,
    'DB projection must exclude internal columns'
  );
  assert.equal(isPublicProduct(fixture), true);
  assert.equal(
    isPublicProduct({
      ...fixture,
      seller: { ...fixture.seller, verified: false },
    }),
    false
  );
  for (const state of [
    { active: false },
    { isTest: true },
    { eligibilityStatus: 'PENDING' },
    { eligibilityStatus: 'REJECTED' },
    { eligibilityStatus: 'REVIEW' },
  ])
    assert.equal(isPublicProduct({ ...fixture, ...state }), false);

  const originalMany = prisma.product.findMany;
  const originalFirst = prisma.product.findFirst;
  let calls = 0;
  const validate = (args: unknown) => {
    const query = args as {
      where: Record<string, unknown>;
      select: typeof publicProductSelect;
      include?: unknown;
    };
    assert.equal(query.include, undefined);
    assert.deepEqual(query.where.seller, { verified: true });
    assert.equal(query.where.active, true);
    assert.equal(query.where.isTest, false);
    assert.equal(query.where.eligibilityStatus, 'APPROVED');
    assert.ok(query.select, 'public route must use an explicit selection');
    return query;
  };
  try {
    prisma.product.findMany = (async args => {
      calls++;
      const query = validate(args);
      return [project(fixture, query.select)];
    }) as typeof originalMany;
    prisma.product.findFirst = (async args => {
      calls++;
      const query = validate(args);
      assert.equal(
        query.where.id,
        fixture.id,
        'await dynamic params and bind the requested product'
      );
      return project(fixture, query.select);
    }) as typeof originalFirst;
    const request = new NextRequest('http://localhost/api/products?locale=en');
    const listing = await listProducts(request);
    assert.equal(listing.status, 200);
    const listBody = await listing.json();
    assert.equal(listBody[0].title, 'Pottery');
    assert.equal(listBody[0].seller.displayName, 'Public Potter');
    assert.equal(JSON.stringify(listBody).includes(privateValue), false);
    const detail = await getProduct(request, {
      params: Promise.resolve({ id: fixture.id }),
    });
    assert.equal(detail.status, 200);
    assert.equal(
      JSON.stringify(await detail.json()).includes(privateValue),
      false
    );
    const invalid = await getProduct(request, {
      params: Promise.resolve({ id: '' }),
    });
    assert.equal(invalid.status, 404);
    assert.equal(
      calls,
      2,
      'invalid ID must never become an unconstrained query'
    );
    prisma.product.findFirst = (async args => {
      validate(args);
      return null;
    }) as typeof originalFirst;
    const missing = await getProduct(request, {
      params: Promise.resolve({ id: 'hidden-product' }),
    });
    assert.equal(missing.status, 404);
  } finally {
    prisma.product.findMany = originalMany;
    prisma.product.findFirst = originalFirst;
  }
  console.log(
    'Public product projection, publication and route regression tests passed'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
