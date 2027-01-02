import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import {
  catalogQueries,
  searchProducts,
  type SearchFilters,
} from '../lib/search';

// npm run test:integration -- --measure-search
// Time the actual SELECT separately from transfer, matching and the card read.
async function measureSearch(sellerId: string) {
  await prisma.$executeRaw`
    INSERT INTO "Product" (id, slug, "sellerId", title, description, "priceToman", stock, "eligibilityStatus", "updatedAt")
    SELECT ${sellerId}::text || i::text, ${sellerId}::text || i::text, ${sellerId},
      CASE WHEN i % 100 = 0 THEN 'کاسهٔ سفالی لعاب سبز' ELSE 'گلیم دست‌باف' END,
      repeat('محصول آزمایشی دست‌ساز برای اندازه‌گیری زمان جست‌وجو. ', 4), 100000, 1, 'APPROVED', now()
    FROM generate_series(1, 5000) i
  `;
  for (const query of ['سبز کاسه', 'کاسح']) {
    const filters = { sellerId, query };
    const plan = await prisma.$queryRaw<{ 'QUERY PLAN': string }[]>`
      EXPLAIN (ANALYZE, TIMING OFF) ${catalogQueries(filters).candidates}
    `;
    const start = performance.now();
    const result = await searchProducts(filters);
    const elapsed = performance.now() - start;
    assert.equal(result.pagination.total, 50);
    console.log(
      query,
      plan.at(-1)?.['QUERY PLAN'],
      'Full search (ms)',
      elapsed.toFixed(1)
    );
  }
}

async function main() {
  const token = randomUUID();
  const userIds: string[] = [];
  const sellerIds: string[] = [];
  const makeSeller = async (displayName: string, verified: boolean) => {
    const handle = 'starry-clay-' + sellerIds.length + '-' + token;
    const seller = await prisma.sellerProfile.create({
      data: {
        handle,
        displayName,
        verified,
        shopName: 'Oak studio',
        phone: '993845772',
        address: 'secretstreet',
        verificationNotes: 'privatenotes',
        user: {
          create: { email: handle + '@example.invalid', password: 'synthetic' },
        },
      },
    });
    userIds.push(seller.userId);
    sellerIds.push(seller.id);
    return seller.id;
  };
  const ceramics = await prisma.category.findUniqueOrThrow({
    where: { slug: 'ceramics' },
  });
  try {
    const sellerId = await makeSeller('Niloofar', true);
    const create = (
      title: string,
      data: Partial<Prisma.ProductUncheckedCreateInput> = {}
    ) =>
      prisma.product.create({
        data: {
          title,
          slug: 'search-' + randomUUID(),
          sellerId,
          description: 'Handcrafted',
          priceToman: 500,
          stock: 1,
          active: true,
          eligibilityStatus: 'APPROVED',
          ...data,
        },
      });

    const bowl = await create('کاسهٔ سفالی لعاب سبز', {
      slug: 'invisibleslug-' + token,
      categoryId: ceramics.id,
      eligibilityReasons: 'confidentialreason',
      enhancementSuggestion: {
        create: { sourceRevision: 0, content: { title: 'unapprovedproposal' } },
      },
      translations: {
        create: [
          {
            locale: 'en',
            title: 'Green ceramic bowl',
            description: 'شکوفهٔ پنهانی',
          },
          {
            locale: 'fa',
            title: 'invisibleoverride',
            description: 'unpublishedtext',
          },
          { locale: 'de', title: 'unsichtbar', description: 'verborgen' },
        ],
      },
      tags: {
        fa: ['دست_ساز'],
        en: ['Café_glaze', { note: 'hiddenobject' }],
        other: ['othertag'],
      },
      attributes: { create: [{ key: 'DIMENSIONS', value: '٢٠ سانتی متر' }] },
    });
    const enamel = await create('میناکاری', {
      slug: 'enamel-vase-' + token,
      tags: ['دریایی'],
      translations: {
        create: {
          locale: 'en',
          title: 'عنوان مخفی',
          description: 'Turquoise enamel',
        },
      },
    });
    const termeh = await create('ترمه');
    const kilim = await create('گلیم بیجار');
    const box = await create('جعبه', {
      attributes: { create: [{ key: 'MATERIAL', value: 'چوب گردو' }] },
    });
    for (const state of [
      { active: false },
      { isTest: true },
      { eligibilityStatus: 'REVIEW' },
      { eligibilityStatus: 'REJECTED' },
    ]) {
      await create('withdrawn کاسح', state);
    }

    const find = (query: string, filters: SearchFilters = {}) =>
      searchProducts({ query, sellerId, ...filters });
    const check = async (
      query: string,
      expected: { id: string }[],
      similar = false,
      filters: SearchFilters = {}
    ) => {
      const result = await find(query, filters);
      assert.equal(result.pagination.total, expected.length, query);
      assert.deepEqual(
        result.products.map(p => p.id),
        expected.map(p => p.id),
        query
      );
      assert.equal(result.similar, similar, query);
      return result;
    };
    for (const query of [
      'کاسه',
      'کاسهٔ',
      'کاسه‌ها',
      'کاسه ها',
      'کاسه‌های',
      'كاسة',
      'کاسۀ',
      'کاسه سبز',
      'سبز کاسه',
      'سرامیک',
      'Ceramics',
      'bowl',
      'BÓWL',
      '۲۰ سانتی‌متر',
      '20 سانتیمتر',
      '٢٠ سانتی متر',
      'دست ساز',
      'cafe',
      'سفالی GLAZE Niloofar ۲۰',
      'Oak سبز',
      'studio bowl',
    ])
      await check(query, [bowl]);
    for (const query of [
      'ميناكاري',
      'مینا کاری',
      'مینا‌کاری',
      'دریایی',
      'turquoise',
    ]) {
      await check(query, [enamel], false, { locale: 'en' });
    }
    await check('enamel vase', [enamel]);
    const fallback = await check('vase', [enamel], false, { locale: 'en' });
    assert.equal(
      fallback.products[0].title,
      enamel.slug
        .split('-')
        .map(word => word[0].toUpperCase() + word.slice(1))
        .join(' ')
    );
    await check('تِرمه', [termeh]);
    await check('ترمه', [termeh]);
    await check('چوب گردو', [box]);
    await check('کاسح', [bowl], true);
    await check('سبز کاسح', [bowl], true);
    await check('چوب کاسح', []);
    await check('کاسح', [], false, { maxPrice: 499 });
    await check('سبح', []);
    await check('گلیم', [kilim]);
    assert.equal((await check('bowl', [bowl])).products[0].title, bowl.title);
    const english = (await check('سبز', [bowl], false, { locale: 'en' }))
      .products[0];
    assert.equal(english.title, 'Green ceramic bowl');
    assert.equal(english.description, bowl.description);
    for (const query of [
      'withdrawn',
      'confidentialreason',
      'unapprovedproposal',
      'privatenotes',
      '993845772',
      'secretstreet',
      'invisibleoverride',
      'invisibleslug',
      'starry clay',
      'unpublishedtext',
      'unsichtbar',
      'verborgen',
      'پنهانی',
      'مخفی',
      'othertag',
      'hiddenobject',
      'b%wl',
      'b_wl',
      'b\\owl',
      "'bowl'",
      '<b>',
      '🍵bowl',
      'x'.repeat(30000),
      'bowl '.repeat(1000) + 'absent',
    ])
      await check(query, []);
    const empty = await find('');
    assert.equal(empty.pagination.total, 5);
    for (const query of ['%', '_', '\\', '"', "'", '🏺', '  ‌ ']) {
      assert.deepEqual(await find(query), empty);
    }
    // An exact hit suppresses similar hits only within the active filters.
    const exact = await create('کاسح', { priceToman: 900 });
    await check('کاسح', [exact]);
    await check('کاسح', [bowl], true, { categoryId: ceramics.id });
    await check('کاسح', [bowl], true, { minPrice: 500, maxPrice: 500 });
    for (const [title, eligibilityStatus, visible] of [
      ['پرسلان', 'APPROVED', true],
      ['پرسلان', 'REVIEW', false],
      ['پرسلان', 'APPROVED', true],
    ] as const) {
      await prisma.product.update({
        where: { id: exact.id },
        data: { title, eligibilityStatus },
      });
      await check('پرسلان', visible ? [exact] : []);
      await check('کاسح', [bowl], true);
    }

    // The English shop handle is shown only for a Persian maker name.
    const persianSeller = await makeSeller('مینا', false);
    const pendant = await create('آویز', { sellerId: persianSeller });
    await check('clay starry', [], false, { sellerId: persianSeller });
    await prisma.sellerProfile.update({
      where: { id: persianSeller },
      data: { verified: true },
    });
    await check('clay starry', [pendant], false, { sellerId: persianSeller });
    await check('starry clay', [pendant], false, {
      sellerId: persianSeller,
      locale: 'en',
    });

    // Unique query across two sellers. Tie both timestamps and prices.
    const key = 'lapis' + token.replaceAll('-', '');
    const date = (day: number) => new Date(Date.UTC(2026, 0, day));
    const a = await create(key, { createdAt: date(1), priceToman: 300 });
    const b = await create(key, { createdAt: date(2), priceToman: 200 });
    const c = await create(key, { createdAt: date(2), priceToman: 200 });
    const out = await create(key, {
      createdAt: date(9),
      priceToman: 100,
      stock: 0,
    });
    const tag = await create('tag', { tags: [key], createdAt: date(5) });
    const fact = await create('fact', {
      attributes: { create: [{ key: 'CARE', value: key }] },
      createdAt: date(4),
    });
    const maker = await create('maker', {
      sellerId: await makeSeller(key, true),
      createdAt: date(7),
    });
    const body = await create('body', { description: key, createdAt: date(8) });
    await create(key, { sellerId: await makeSeller('Waiting', false) });
    const featured = {
      query: '',
      sellerId,
      sortBy: 'newest',
      limit: 4,
    } as const;
    const soldOut = await create('newest sold out', {
      stock: 0,
      createdAt: new Date('2099-01-01'),
    });
    assert.equal((await searchProducts(featured)).products[0].id, soldOut.id);
    const available = await searchProducts({ ...featured, inStockFirst: true });
    assert.equal(available.products.length, 4);
    assert.ok(available.products.every(item => item.stock > 0));
    const ranked = [
      ...[b.id, c.id].sort(),
      a.id,
      out.id,
      tag.id,
      fact.id,
      maker.id,
      body.id,
    ];
    const read = (filters: SearchFilters = {}) =>
      searchProducts({ query: key, ...filters });
    assert.deepEqual(
      (await read()).products.map(p => p.id),
      ranked
    );
    const pages = [];
    for (const page of [1, 2, 999]) {
      const result = await read({ page, limit: 3, clampPage: true });
      assert.equal(result.pagination.page, Math.min(page, 3));
      assert.equal(result.pagination.pages, 3);
      assert.equal(result.pagination.total, 8);
      pages.push(...result.products.map(p => p.id));
    }
    assert.deepEqual(pages, ranked);
    assert.equal(
      (await read({ verifiedOnly: true })).pagination.total,
      ranked.length
    );
    await prisma.sellerProfile.update({
      where: { id: maker.sellerId },
      data: { verified: false, refusedAt: new Date() },
    });
    for (const verifiedOnly of [false, true])
      assert.equal((await read({ verifiedOnly })).pagination.total, 7);
    assert.equal((await read({ sortBy: 'oldest' })).products[0].id, a.id);
    assert.equal((await read({ sortBy: 'newest' })).products[0].id, out.id);
    assert.equal((await read({ sortBy: 'price_asc' })).products[0].id, out.id);
    assert.equal(
      (await read({ sortBy: 'price_desc' })).products[0].id,
      body.id
    );
    if (process.argv.includes('--measure-search'))
      await measureSearch(await makeSeller('Measurement', true));
  } finally {
    await prisma.productTranslation.deleteMany({
      where: { product: { sellerId: { in: sellerIds } } },
    });
    await prisma.product.deleteMany({ where: { sellerId: { in: sellerIds } } });
    await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
}

main().finally(() => prisma.$disconnect());
