import assert from 'node:assert/strict';
import '../scripts/dev/guard-test.mjs';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import * as publicProduct from '@/lib/public-product';
import { searchProducts } from '@/lib/search';
import fa from '../locales/fa.json';
import en from '../locales/en.json';
import { loadRoute } from './helpers/load-route';

// Track created resources for cleanup
const createdProductIds: string[] = [];
const createdSellerIds: string[] = [];
const createdUserIds: string[] = [];

async function seedProduct() {
  const seller = await prisma.sellerProfile.create({
    data: {
      user: {
        create: { email: `test_${Date.now()}@example.com`, password: 'x' },
      },
      shopName: 'Test Search Shop',
      displayName: 'Test Search Seller',
      handle: `test-search-${Date.now()}`,
      verified: true,
    },
    include: { user: true },
  });

  // Track for cleanup
  createdSellerIds.push(seller.id);
  createdUserIds.push(seller.userId);

  const category = await prisma.category.upsert({
    where: { slug: 'ceramics' },
    update: {},
    create: { slug: 'ceramics', name: 'Ceramics' },
  });

  const product = await prisma.product.create({
    data: {
      sellerId: seller.id,
      categoryId: category.id,
      title: 'Handmade Ceramic Bowl',
      slug: `search-ceramic-bowl-${Date.now()}`,
      description: 'A lovely handmade bowl',
      priceToman: 100000,
      stock: 5,
      active: true,
      eligibilityStatus: 'APPROVED',
      translations: {
        create: {
          locale: 'en',
          title: 'Handmade Ceramic Bowl',
          description: 'A lovely handmade bowl',
        },
      },
    },
  });

  // Track for cleanup
  createdProductIds.push(product.id);

  return product;
}

async function cleanup() {
  // Delete in order: translations -> products -> sellers -> users
  if (createdProductIds.length > 0) {
    await prisma.listingImage.deleteMany({
      where: { productId: { in: createdProductIds } },
    });
    await prisma.productTranslation.deleteMany({
      where: { productId: { in: createdProductIds } },
    });
    await prisma.product.deleteMany({
      where: { id: { in: createdProductIds } },
    });
  }
  if (createdSellerIds.length > 0) {
    await prisma.sellerProfile.deleteMany({
      where: { id: { in: createdSellerIds } },
    });
  }
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  }
}

async function run() {
  try {
    // Default locale partial
    const p1 = await seedProduct();
    const r1 = await searchProducts({
      query: 'Ceram',
      limit: 10,
      locale: 'fa',
    });
    const s1 = r1.products.map(x => x.slug);
    assert.ok(
      s1.includes(p1.slug),
      'Expected partial fa match to include product'
    );

    // English translation partial
    const p2 = await seedProduct();
    const r2 = await searchProducts({
      query: 'Ceram',
      limit: 10,
      locale: 'en',
    });
    const s2 = r2.products.map(x => x.slug);
    assert.ok(
      s2.includes(p2.slug),
      'Expected partial en match to include product'
    );

    // Middle substring
    const p3 = await seedProduct();
    const r3 = await searchProducts({ query: 'rami', limit: 10, locale: 'en' });
    const s3 = r3.products.map(x => x.slug);
    assert.ok(
      s3.includes(p3.slug),
      'Expected middle-substring match to include product'
    );

    const cover = await prisma.listingImage.create({
      data: { productId: p3.id, url: '/approved-cover.png', alt: 'Approved' },
    });
    let withdrawn = false;
    const concurrentRead = prisma.$extends({
      query: {
        async $queryRaw({ args, query }) {
          const rows = await query(args);
          if (
            !withdrawn &&
            Array.isArray(rows) &&
            rows.some(row => row.id === p3.id)
          ) {
            withdrawn = true;
            // Commit the gallery change from a different connection after
            // search has read the still-approved product.
            await prisma.product.update({
              where: { id: p3.id },
              data: {
                eligibilityStatus: 'REVIEW',
                images: {
                  update: {
                    where: { id: cover.id },
                    data: { url: '/unreviewed-cover.png', alt: 'Unreviewed' },
                  },
                },
              },
            });
          }
          return rows;
        },
      },
    });
    const searchDuringWithdrawal = loadRoute<typeof import('../lib/search')>(
      'lib/search.ts',
      {
        '@/lib/prisma': { prisma: concurrentRead },
        '@/lib/public-product': publicProduct,
        '@/lib/product-fields': await import('../lib/product-fields'),
        '@/lib/search-text': await import('../lib/search-text'),
        '@/lib/persian-text': await import('../lib/persian-text'),
        '@/lib/translator': await import('../lib/translator'),
        '@/locales/fa.json': fa,
        '@/locales/en.json': en,
        '@prisma/client': { Prisma },
      }
    ).searchProducts;
    const racing = await searchDuringWithdrawal({
      query: 'rami',
      locale: 'en',
    });
    assert.ok(withdrawn, 'The withdrawal must commit during the search');
    const images = racing.products.find(row => row.id === p3.id)?.images;
    assert.equal(images?.length, 1);
    assert.equal(images[0].url, '/approved-cover.png');
    assert.equal(images[0].alt, 'Approved');
    for (const filters of [{ query: 'rami', locale: 'en' }, {}]) {
      const next = await searchProducts(filters);
      assert.equal(
        next.products.some(row => row.id === p3.id),
        false
      );
    }

    console.log('🎉 Search partial match tests passed');
  } catch (err) {
    console.error('❌ Search partial match tests failed:', err);
    process.exitCode = 1;
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }
}

run();
