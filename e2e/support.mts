import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  test as base,
  expect,
  type BrowserContext,
  type Frame,
  type Page,
  type Request,
  type Response,
} from '@playwright/test';
import type { Cart, CartItem } from '@prisma/client';
import { localDir, root } from '../scripts/dev/environment.mjs';
import { browserTarget } from '../scripts/dev/browser-target.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';
import { productPhotoOwnerPrefix } from '../lib/product-image-id';
import { MODERATION_PAGE_SIZE } from '../lib/product-moderation';
import fa from '../locales/fa.json' with { type: 'json' };
import en from '../locales/en.json' with { type: 'json' };
import {
  cartRateIdentifiers,
  clearRateLimits,
  readRateLimits,
  restoreRateLimits,
} from './rate-limits.mjs';

export { expect };
export const locales = ['fa', 'en'] as const;
export type Locale = (typeof locales)[number];
export const messages = { fa, en };
export const seededBowl = 'synthetic-ceramic-bowl';
const bowlId = 'kk_local_bowl';
const roles = ['buyer', 'seller', 'admin'] as const;
type Role = (typeof roles)[number];
const buyer = 'kk_local_buyer';
const seller = 'kk_local_shop';
const email = (role: Role) => `${role}@kiarakraft.invalid`;
const userIds = roles.map(role => `kk_local_${role}`);
const imagePath = path.join(root, 'e2e/fixtures/synthetic-bowl.png');
const fixtureImage = readFileSync(imagePath);
function mockPhoto(userId: string) {
  return (
    'https://res.cloudinary.com/kiarakraft-e2e/image/upload/' +
    productPhotoOwnerPrefix(userId) +
    'synthetic-bowl.png'
  );
}
export const imageUrl = mockPhoto('kk_local_seller');

type Scenario = {
  title: string;
  search: string;
  sellerEmail: string;
  listingPhoto: (userId: string) => string;
  addOperatorWork: (text: string) => Promise<void>;
  reviseOperatorProduct: () => Promise<void>;
  addEarlierReviews: () => Promise<void>;
  addTransfer: (productId: string, legacy?: 'sent' | 'broken') => Promise<void>;
  addPurchase: (products?: 1 | 2) => Promise<void>;
  addSellerOrders: (productId: string) => Promise<void>;
  addBowlListing: (stock: number) => Promise<string>;
  addNewerSoldOutBowls: () => Promise<void>;
  addShop: (populated: boolean) => Promise<{
    handle: string;
    name: string;
    bio: string;
    privateValues: string[];
    slugs: string[];
  }>;
  changeBowlPrice: (price: number) => Promise<void>;
  bowlOrderTotals: () => Promise<number[]>;
  readSellerShop: () => Promise<{ handle: string; displayName: string }>;
  readListingImages: (productId: string) => Promise<Array<{ id: string }>>;
  waitForReview: (slug: string) => Promise<void>;
  newPage: () => Promise<Page>;
  resetCartRateLimits: () => Promise<void>;
  useSeededCart: () => void;
  expectNotification: (orderId: string, type: string) => Promise<void>;
};

export const test = base.extend<{ scenario: Scenario }>({
  scenario: async (
    { browser, viewport, isMobile, hasTouch, locale, baseURL },
    runScenario
  ) => {
    const { origin, env } = browserTarget();
    assert.equal(baseURL, origin);
    const [a, b, c] = randomBytes(3);
    const ip = `127.${a}.${b}.${c}`;
    // Letters only: a random run of digits can look like a phone number.
    const search =
      'fixture' +
      randomBytes(7)
        .toString('hex')
        .replace(/\d/g, digit => 'ghijklmnop'[Number(digit)]);
    const title = `Synthetic ceramic bowl ${search}`;
    const sellerEmail = `seller-${search}@kiarakraft.invalid`;
    const shops = [search + '-one', search + '-two'];
    const contexts: BrowserContext[] = [];
    const cartRequests = new Set<Request>();
    const photos = new Set([imageUrl]);
    let usesSeededCart = false;
    const cartRates = cartRateIdentifiers(ip, userIds);
    const checkoutRates = [
      `user:${buyer}:/api/orders`,
      `user:${buyer}:/api/payments/create`,
      `user:${buyer}:/api/payments/callback`,
    ];
    const sharedRates = [
      ...cartRates,
      ...checkoutRates,
      ...roles.flatMap(role => [
        `account_lock:${email(role)}`,
        `login_attempts:${email(role)}`,
      ]),
      'user:kk_local_seller:/api/seller/products',
      'jobs:opportunistic',
      'user:kk_local_admin:/api/admin/payments/mark-paid',
      'user:kk_local_admin:/api/admin/sellers/verify',
      ...shops.map(
        id => 'user:kk_local_admin:/api/admin/sellers/' + id + '/documents'
      ),
      'user:kk_local_admin:/api/admin/reviews/' + search + '-pending/status',
      `user:kk_local_admin:/api/admin/orders/${search}/status`,
      `user:kk_local_seller:/api/seller/orders/${search}/status`,
      ...[
        '',
        '/' + search + '-cover',
        '/' + search + '-detail',
        '/' + search + '-missing',
      ].map(
        suffix =>
          `user:kk_local_seller:/api/seller/products/${search}/images${suffix}`
      ),
    ];

    const db = await connectLocal(env.DATABASE_URL, env.KK_DATABASE_KIND);
    try {
      await verifyIdentity(db, env.KK_DATABASE_KIND);
      const readCarts = async () =>
        (
          await db.query<Cart>(
            'SELECT * FROM "Cart" WHERE "userId" = ANY($1::text[]) OR "userId"=(SELECT id FROM "User" WHERE email=$2) ORDER BY id',
            [userIds, sellerEmail]
          )
        ).rows;
      const readBuyerItems = async () =>
        (
          await db.query<CartItem>(
            'SELECT i.* FROM "CartItem" i JOIN "Cart" c ON c.id=i."cartId" WHERE c."userId"=$1 ORDER BY i.id',
            [buyer]
          )
        ).rows;
      const carts = await readCarts();
      const items = await readBuyerItems();
      const rates = await readRateLimits(db, sharedRates);
      const resetCartRateLimits = async () => {
        await clearRateLimits(db, cartRates);
      };
      const existingBuyerCart = carts.find(cart => cart.userId === buyer);
      if (existingBuyerCart && items.length > 0) {
        await db.query('DELETE FROM "CartItem" WHERE "cartId"=$1', [
          existingBuyerCart.id,
        ]);
      }
      try {
        await clearRateLimits(db, [...cartRates, ...checkoutRates]);
        await runScenario({
          title,
          search,
          sellerEmail,
          listingPhoto(userId) {
            const url = mockPhoto(userId);
            photos.add(url);
            return url;
          },
          resetCartRateLimits,
          addShop: async populated => {
            const handle = `synthetic-${'studio'.repeat(12)}-${search}`;
            const name = `Synthetic studio ${'wheel'.repeat(22)}`;
            const bio = `این داستان کارگاه من است.\n${'سفال'.repeat(130)}\nاز همراهی شما سپاسگزارم.`;
            const accountId = `${search}-maker-account`;
            const phone = '+1-202-555-0174';
            const address = `${search}-private-address`;
            const notes = `${search}-verification-notes`;
            const nationalIdHash = `${search}-national-id`;
            const shopId = `${search}-shop`;
            const first = `${handle}-21`;
            await db.query('BEGIN');
            try {
              await db.query(
                `INSERT INTO "User" (id, email, password, role, "updatedAt")
                 VALUES ($1, $2, 'unused', 'SELLER', now())`,
                [accountId, sellerEmail]
              );
              await db.query(
                `INSERT INTO "SellerProfile" (id, "userId", handle, "shopName", "displayName", bio,
                   phone, address, "verificationNotes", "nationalIdHash", city, province, website,
                   "bannerUrl", "avatarUrl", verified, "createdAt", "updatedAt")
                 VALUES ($1, $2, $3, $4, 'Synthetic maker', $5, $6, $7, $8, $9, 'Tehran', 'tehran',
                         $10, $11, $12, $13, '2024-04-01 12:00:00', now())`,
                [
                  shopId,
                  accountId,
                  handle,
                  name,
                  populated ? bio : null,
                  phone,
                  address,
                  notes,
                  nationalIdHash,
                  populated
                    ? 'https://example.invalid/studio'
                    : 'httpx://example.invalid/studio',
                  populated ? '/categories/woodwork.webp' : null,
                  populated ? '/categories/ceramics.webp' : null,
                  true,
                ]
              );
              if (populated) {
                // Tied timestamps straddle the page boundary.
                await db.query(
                  `INSERT INTO "Product" (id, "sellerId", title, slug, description, "priceToman",
                     stock, "eligibilityStatus", "createdAt", "updatedAt")
                   SELECT $2 || '-' || lpad(n::text, 2, '0'), $1, 'Synthetic listing ' || n,
                          $2 || '-' || lpad(n::text, 2, '0'), 'Synthetic description', 100000,
                          10, 'APPROVED', '2026-01-01', now()
                   FROM generate_series(1, 21) AS n`,
                  [shopId, handle]
                );
                await db.query(
                  `INSERT INTO "ListingImage" (id, "productId", url, alt)
                   VALUES ($1 || '-image', $1, '/categories/ceramics.webp', 'Synthetic saved alt')`,
                  [first]
                );
                await db.query(
                  `INSERT INTO "Review" (id, "productId", "userId", rating, status, "updatedAt")
                   VALUES ($1 || '-approved', $1, $2, 4, 'APPROVED', now()),
                          ($1 || '-pending', $1, 'kk_local_admin', 1, 'PENDING', now())`,
                  [first, buyer]
                );
              }
              await db.query(
                `INSERT INTO "Product" (id, "sellerId", title, slug, description, "priceToman",
                   "eligibilityStatus", active, "isTest", "updatedAt")
                 VALUES ($2 || '-pending', $1, 'Pending listing', $2 || '-pending', '', 100000, 'PENDING', true, false, now()),
                        ($2 || '-inactive', $1, 'Inactive listing', $2 || '-inactive', '', 100000, 'APPROVED', false, false, now()),
                        ($2 || '-test', $1, 'Test listing', $2 || '-test', '', 100000, 'APPROVED', true, true, now())`,
                [shopId, handle]
              );
              await db.query('COMMIT');
            } catch (error) {
              await db.query('ROLLBACK');
              throw error;
            }
            return {
              handle,
              name,
              bio,
              privateValues: [
                phone,
                address,
                notes,
                nationalIdHash,
                accountId,
                sellerEmail,
              ],
              slugs: populated
                ? Array.from(
                    { length: 21 },
                    (_, index) =>
                      `${handle}-${String(21 - index).padStart(2, '0')}`
                  )
                : [],
            };
          },
          addNewerSoldOutBowls: async () => {
            // Enough newer listings to fill the entire selection before sorting.
            const inserted = await db.query(
              `INSERT INTO "Product" (id,"sellerId","categoryId",title,slug,description,"priceToman",stock,"eligibilityStatus","createdAt","updatedAt")
               SELECT p.id||'-out-'||n, p."sellerId",p."categoryId",p.title,p.slug||'-out-'||n,'Sold out',100000,0,'APPROVED',
                      p."createdAt" + n * interval '1 minute',now()
               FROM "Product" p CROSS JOIN generate_series(1,4) AS n
               WHERE p.id=$1 AND p."sellerId"=$2 AND p.title=$3`,
              [search, seller, title]
            );
            assert.equal(inserted.rowCount, 4);
          },
          addBowlListing: async stock => {
            const inserted = await db.query(
              `INSERT INTO "Product" (id, "sellerId", "categoryId", title, slug, description,
                 "priceToman", stock, "eligibilityStatus", "updatedAt")
               SELECT $1, "sellerId", "categoryId", $2, $1, $3, 100000, $6, 'APPROVED', now()
               FROM "Product" WHERE id=$4 AND "sellerId"=$5`,
              [
                search,
                title,
                'Synthetic bowl.\nSecond description line.',
                bowlId,
                seller,
                stock,
              ]
            );
            assert.equal(inserted.rowCount, 1);
            await db.query(
              `INSERT INTO "ListingImage" (id, "productId", url, alt, "sortOrder")
               VALUES ($1 || '-detail', $1, '/categories/woodwork.webp', 'Synthetic detail', 1),
                      ($1 || '-cover', $1, '/categories/ceramics.webp', 'Synthetic cover', 0),
                      ($1 || '-missing', $1, $2, 'Synthetic missing photo', 2)`,
              [search, `/missing-product-photo-${search}.png`]
            );
            await db.query(
              `INSERT INTO "Review" (id, "productId", "userId", rating, title, body, status, "updatedAt")
               VALUES ($1 || '-approved', $1, $2, 4, 'Synthetic approved review', 'Review body', 'APPROVED', now()),
                      ($1 || '-pending', $1, $3, 5, 'Synthetic pending review', 'Pending body', 'PENDING', now())`,
              [search, buyer, 'kk_local_admin']
            );
            return search;
          },
          addTransfer: async (productId, legacy) => {
            // Prisma reads these columns as UTC. A plain now() uses the
            // database time zone and can date the order in the future.
            await db.query(
              `WITH placed AS (
                INSERT INTO "Order" (id,"userId","addressId",status,"totalToman","createdAt","updatedAt")
                VALUES ($1,$2,'kk_local_address','PENDING',100000,
                  now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC') RETURNING id
              ), line AS (
                INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceToman")
                SELECT id,id,$3,1,100000 FROM placed
              )
              INSERT INTO "Payment" (id,"orderId",gateway,status,"amountToman","updatedAt")
              SELECT id,id,'OFFLINE','INITIATED',100000,now() FROM placed`,
              [search, buyer, productId]
            );
            if (legacy) {
              await db.query(
                `UPDATE "Order" SET status='SHIPPED' WHERE id=$1`,
                [search]
              );
              await db.query(
                `UPDATE "Payment" SET status='PAID' WHERE "orderId"=$1`,
                [search]
              );
              if (legacy === 'broken')
                await db.query(
                  `INSERT INTO "OrderShipping" (id,"orderId",status,method,"priceToman",history,"updatedAt")
                VALUES ($1,$1,'SHIPPED','STANDARD',0,'{"events":"unreadable"}',now())`,
                  [search]
                );
            }
          },
          addPurchase: async (products = 1) => {
            // Two units in total, either two plates or one plate and one cup.
            // Both listings are withdrawn and have purchase-time snapshots.
            await db.query(
              `WITH product AS (
                 INSERT INTO "Product" (id,"sellerId",title,slug,description,"priceToman","updatedAt")
                 SELECT id,$2,$3,id,'Synthetic',40000,now()
                 FROM (VALUES ($1 || '-hidden'), ($1 || '-cup')) AS listings(id)
                 WHERE id=$1 || '-hidden' OR $6::int=2 RETURNING id
               ), receipt AS (
                 INSERT INTO "Order" (id,"userId","addressId",status,"totalToman","createdAt","updatedAt")
                 VALUES ($1,$4,'kk_local_address','DELIVERED',80000,now()-interval '3 days',now()) RETURNING id
               ), paid AS (
                 INSERT INTO "Payment" (id,"orderId",gateway,status,"amountToman","updatedAt")
                 SELECT id,id,'OFFLINE','PAID',80000,now() FROM receipt
               ), delivered AS (
                 INSERT INTO "OrderShipping" (id,"orderId",method,status,"priceToman",history,"updatedAt")
                 SELECT id,id,'PICKUP','DELIVERED',0,
                    jsonb_build_object('events',jsonb_build_array(jsonb_build_object(
                      'kind','transition','status','DELIVERED','timestamp',$5::text))),now() FROM receipt
               )
               INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceToman","snapshotTitle","snapshotTitleEn","snapshotImageUrl")
               SELECT p.id,r.id,p.id,2/$6::int,40000,
                 CASE WHEN p.id=$1 || '-hidden' THEN 'بشقاب سفالی' ELSE 'فنجان' END,
                 CASE WHEN p.id=$1 || '-hidden' THEN 'Ceramic plate' ELSE 'Cup' END,
                 '/categories/ceramics.webp'
               FROM receipt r CROSS JOIN product p`,
              [
                search,
                seller,
                title,
                buyer,
                new Date(Date.now() - 86400000).toISOString(),
                products,
              ]
            );
            await db.query(
              `INSERT INTO "WishlistItem" (id,"userId","productId","snapshotTitle","snapshotTitleEn","snapshotImageUrl")
               VALUES ($1,$2,$1,'کاسه','Bowl',null),
                      ($1 || '-hidden',$2,$1 || '-hidden','بشقاب سفالی','Ceramic plate','/categories/ceramics.webp')`,
              [search, buyer]
            );
          },
          addSellerOrders: async productId => {
            // The scenario cleanup owns this synthetic second shop by email.
            await db.query(
              `WITH account AS (
                 INSERT INTO "User" (id,email,password,role,"updatedAt")
                 VALUES ($1,$2,'synthetic-only','SELLER',now()) RETURNING id
               ), shop AS (
                 INSERT INTO "SellerProfile" (id,"userId",handle,"shopName","displayName","updatedAt")
                 SELECT id,id,id,'Second shop','Second maker',now() FROM account RETURNING id
               )
               INSERT INTO "Product" (id,"sellerId",title,slug,description,"priceToman","updatedAt")
               SELECT id || '-other',id,'Other maker item',id || '-other','Second item',50000,now() FROM shop`,
              [search, sellerEmail]
            );
            await db.query(
              `WITH orders AS (
                INSERT INTO "Order" (id,"userId","addressId",status,"totalToman","updatedAt")
                VALUES ($1,$2,'kk_local_address','PAID',80000,now()),
                       ($1 || '-mixed',$2,'kk_local_address','PAID',130000,now()) RETURNING id
               )
               INSERT INTO "OrderItem" (id,"orderId","productId",quantity,"unitPriceToman","snapshotTitle","snapshotTitleEn")
               SELECT id,id,$3::text,2,40000,'کاسهٔ آبی','Blue bowl' FROM orders
               UNION ALL SELECT id || '-other',id,$1 || '-other',1,50000,'Other maker item','Other maker item'
               FROM orders WHERE id=$1 || '-mixed'`,
              [search, buyer, productId]
            );
          },
          changeBowlPrice: async price => {
            const updated = await db.query(
              'UPDATE "Product" SET "priceToman"=$1, "updatedAt"=now() WHERE id=$2 AND title=$3 AND "sellerId"=$4',
              [price, search, title, seller]
            );
            assert.equal(updated.rowCount, 1);
          },
          bowlOrderTotals: async () => {
            const { rows } = await db.query<{ totalToman: number }>(
              'SELECT o."totalToman" FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id WHERE o."userId"=$1 AND i."productId"=$2',
              [buyer, search]
            );
            return rows.map(row => row.totalToman);
          },
          readSellerShop: async () => {
            const { rows } = await db.query<{
              handle: string;
              displayName: string;
            }>(
              `SELECT s.handle, s."displayName" FROM "SellerProfile" s JOIN "User" u ON u.id=s."userId"
               WHERE u.email=$1 AND u.role='SELLER'`,
              [sellerEmail]
            );
            assert.equal(rows.length, 1, 'Expected the synthetic seller shop.');
            return rows[0];
          },
          readListingImages: async productId => {
            const { rows } = await db.query<{ id: string }>(
              `SELECT i.id FROM "ListingImage" i JOIN "Product" p ON p.id=i."productId"
               JOIN "SellerProfile" s ON s.id=p."sellerId" JOIN "User" u ON u.id=s."userId"
               WHERE p.id=$1 AND p.title=$2 AND u.email=$3 AND u.role='SELLER'
               ORDER BY i."sortOrder", i.id`,
              [productId, title, sellerEmail]
            );
            return rows;
          },
          reviseOperatorProduct: async () => {
            const result = await db.query(
              `UPDATE "Product" SET revision=revision+1,description='Revised by maker',"updatedAt"=now() WHERE id='c'||$1 AND title=$2 AND "sellerId"=$3`,
              [search, title, seller]
            );
            expect(result.rowCount).toBe(1);
          },
          addOperatorWork: async text => {
            await db.query(
              `INSERT INTO "Product" (id,"sellerId",title,slug,description,"priceToman","eligibilityStatus","updatedAt")
              VALUES ('c'||$1,$2,$3,'c'||$1,'Synthetic',100000,'REVIEW',now()),
              ('c'||$1||'b',$2,$3,'c'||$1||'b','Second submission',100000,'REVIEW',now())`,
              [search, seller, title]
            );
            await db.query(`UPDATE "Review" SET title=$2,body=$2 WHERE id=$1`, [
              search + '-pending',
              text,
            ]);
            await db.query(
              `INSERT INTO "ReturnRequest" (id,"userId","orderId","orderItemId",reason,"updatedAt")
              VALUES ($1,$2,$1,$1||'-hidden',$3,now())`,
              [search, buyer, text]
            );
            for (const shop of shops) {
              const doc = randomUUID();
              await db.query(
                `WITH account AS (
                INSERT INTO "User" (id,email,password,role,"updatedAt")
                VALUES ($1,$1||'@example.invalid','synthetic','SELLER',now()) RETURNING id
              ), maker AS (
                INSERT INTO "SellerProfile" (id,"userId",handle,"shopName","displayName","updatedAt")
                SELECT id,id,id,id,'Synthetic artisan',now() FROM account RETURNING id
              )
              INSERT INTO "SellerDocument" (id,"sellerId","publicId",url,mime,bytes,"resourceType","deliveryType",status)
              SELECT $2,id,$3,'','image/png',1024,'image','authenticated','READY' FROM maker`,
                [
                  shop,
                  doc,
                  'kiarakraft/private-seller-documents/' + shop + '/' + doc,
                ]
              );
            }
          },
          addEarlierReviews: async () => {
            const inserted = await db.query(
              `INSERT INTO "Product" (id, "sellerId", title, slug, description, "priceToman", "eligibilityStatus", "createdAt", "updatedAt")
               SELECT $2 || '-' || n, s.id, 'Synthetic earlier review ' || n, $2 || '-' || n,
                      'Pagination fixture', 1, 'REVIEW', now() - interval '1 day', now()
               FROM "SellerProfile" s JOIN "User" u ON u.id=s."userId"
               CROSS JOIN generate_series(1, $3::int) AS n WHERE u.email=$1 AND s.verified`,
              [sellerEmail, search, MODERATION_PAGE_SIZE]
            );
            assert.equal(inserted.rowCount, MODERATION_PAGE_SIZE);
          },
          waitForReview: async slug => {
            await expect
              .poll(
                async () =>
                  (
                    await db.query(
                      'SELECT "eligibilityStatus" FROM "Product" WHERE slug=$1',
                      [slug]
                    )
                  ).rows[0]?.eligibilityStatus,
                { timeout: 15000 }
              )
              .toBe('REVIEW');
          },
          useSeededCart: () => {
            usesSeededCart = true;
          },
          expectNotification: async (orderId, type) => {
            await expect
              .poll(async () =>
                (
                  await db.query(
                    `SELECT payload->>'channel' AS channel FROM "Job"
                     WHERE type='NOTIFICATION' AND payload->>'orderId'=$1 AND payload->>'event'=$2
                       AND attempts>0 AND status<>'RUNNING' ORDER BY channel`,
                    [orderId, type]
                  )
                ).rows.map(row => row.channel)
              )
              .toEqual(['email', 'push']);
          },
          newPage: async () => {
            const context = await browser.newContext({
              baseURL: origin,
              viewport,
              isMobile,
              hasTouch,
              locale,
              serviceWorkers: 'block',
            });
            contexts.push(context);
            context.on('request', request => {
              if (new URL(request.url()).pathname.startsWith('/api/cart'))
                cartRequests.add(request);
            });
            context.on('requestfinished', request =>
              cartRequests.delete(request)
            );
            context.on('requestfailed', request =>
              cartRequests.delete(request)
            );
            await context.route('**/*', async route => {
              const url = new URL(route.request().url());
              const source =
                url.pathname === '/_next/image'
                  ? url.searchParams.get('url')
                  : null;
              if (
                photos.has(url.href) ||
                photos.has(source ?? '') ||
                (url.origin === origin &&
                  /^\/placeholder(?:-product)?\.jpg$/.test(
                    source ?? url.pathname
                  ))
              ) {
                return route.fulfill({
                  contentType: 'image/png',
                  body: fixtureImage,
                });
              }
              if (
                url.origin !== origin ||
                (source && !/^\/(?!\/)/.test(source))
              ) {
                return route.abort('blockedbyclient');
              }
              if (
                url.pathname.startsWith('/api/') &&
                url.pathname !== '/api/health'
              ) {
                return route.continue({
                  headers: {
                    ...route.request().headers(),
                    'x-forwarded-for': ip,
                  },
                });
              }
              return route.continue();
            });
            return context.newPage();
          },
        });
      } finally {
        // The server finishes a cart request even after its page is closed, and
        // would record it after the cleanup. A test may hold one back for good.
        const deadline = Date.now() + 3_000;
        while (cartRequests.size && Date.now() < deadline)
          await new Promise(done => setTimeout(done, 25));
        await Promise.all(contexts.map(context => context.close()));
        await db.query('BEGIN');
        try {
          await db.query(
            'DELETE FROM "SellerDocument" WHERE "sellerId"=ANY($1::text[])',
            [shops]
          );
          await db.query(
            'DELETE FROM "SellerProfile" WHERE id=ANY($1::text[]) AND "userId"=id',
            [shops]
          );
          await db.query(
            `DELETE FROM "User" WHERE id=ANY($1::text[]) AND email=id||'@example.invalid'`,
            [shops]
          );
          const account = (
            await db.query<{ id: string; shopId: string | null }>(
              `SELECT u.id, s.id AS "shopId" FROM "User" u LEFT JOIN "SellerProfile" s ON s."userId"=u.id WHERE u.email=$1 AND u.role IN ('SELLER','BUYER')`,
              [sellerEmail]
            )
          ).rows[0];
          const products = (
            await db.query<{ id: string }>(
              'SELECT id FROM "Product" WHERE ("sellerId"=$1 AND title=$2) OR "sellerId"=$3',
              [seller, title, account?.shopId ?? null]
            )
          ).rows.map(row => row.id);
          const orders = (
            await db.query<{ id: string }>(
              'SELECT DISTINCT o.id FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id WHERE o."userId"=$1 AND o."addressId"=$2 AND i."productId"=ANY($3::text[])',
              [buyer, 'kk_local_address', products]
            )
          ).rows.map(row => row.id);
          await db.query(
            `DELETE FROM "Job" WHERE payload->>'productId'=ANY($1::text[]) OR payload->>'orderId'=ANY($2::text[]) OR payload->>'reviewId'=$3`,
            [products, orders, search + '-pending']
          );
          await db.query(
            'DELETE FROM "NotificationLog" WHERE "userId"=$1 AND data->>\'orderId\'=ANY($2::text[])',
            [buyer, orders]
          );
          await db.query(
            `DELETE FROM "NotificationLog" WHERE "userId"='kk_local_admin' AND type='review_approved' AND data->>'productTitle'=$1`,
            [title]
          );
          for (const table of [
            'ReturnRequest',
            'Payment',
            'OrderShipping',
            'OrderItem',
          ]) {
            await db.query(
              `DELETE FROM "${table}" WHERE "orderId"=ANY($1::text[])`,
              [orders]
            );
          }
          await db.query(
            'DELETE FROM "Event" WHERE "orderId"=ANY($1::text[]) AND type=$2',
            [orders, 'RETURN_REQUESTED']
          );
          await db.query('DELETE FROM "Order" WHERE id=ANY($1::text[])', [
            orders,
          ]);

          const testCartProducts = usesSeededCart
            ? [bowlId, ...products]
            : products;
          await db.query(
            'DELETE FROM "CartItem" i USING "Cart" c WHERE c.id=i."cartId" AND c."userId"=$1 AND i."productId"=ANY($2::text[])',
            [buyer, testCartProducts]
          );
          assert.deepEqual(
            await readBuyerItems(),
            [],
            'Unexpected concurrent change to the synthetic buyer cart.'
          );
          for (const cart of await readCarts()) {
            if (carts.some(previous => previous.id === cart.id)) continue;
            const removed = await db.query(
              'DELETE FROM "Cart" WHERE id=$1 AND "userId"=$2 AND NOT EXISTS (SELECT 1 FROM "CartItem" WHERE "cartId"=$1)',
              [cart.id, cart.userId]
            );
            assert.equal(
              removed.rowCount,
              1,
              'A newly created synthetic cart contains unexpected items.'
            );
          }
          for (const item of items) {
            await db.query(
              'INSERT INTO "CartItem" (id, "cartId", "productId", quantity, "snapshotTitle", "snapshotImageUrl", "snapshotTitleEn") VALUES ($1,$2,$3,$4,$5,$6,$7)',
              [
                item.id,
                item.cartId,
                item.productId,
                item.quantity,
                item.snapshotTitle,
                item.snapshotImageUrl,
                item.snapshotTitleEn,
              ]
            );
          }

          for (const table of [
            'ListingImage',
            'ProductTranslation',
            'Review',
          ]) {
            await db.query(
              `DELETE FROM "${table}" WHERE "productId"=ANY($1::text[])`,
              [products]
            );
          }
          await db.query(
            'DELETE FROM "AuditLog" WHERE "targetId"=ANY($1::text[])',
            [products]
          );
          await db.query('DELETE FROM "Product" WHERE id=ANY($1::text[])', [
            products,
          ]);
          if (account) {
            await db.query(
              'DELETE FROM "SellerProfile" WHERE id=$1 AND "userId"=$2',
              [account.shopId, account.id]
            );
            await db.query('DELETE FROM "Cart" WHERE "userId"=$1', [
              account.id,
            ]);
            await db.query('DELETE FROM "User" WHERE id=$1 AND email=$2', [
              account.id,
              sellerEmail,
            ]);
            await db.query(
              'DELETE FROM "RateLimit" WHERE identifier LIKE $1 OR identifier=ANY($2::text[])',
              [
                `user:${account.id}:%`,
                [
                  `account_lock:${sellerEmail}`,
                  `login_attempts:${sellerEmail}`,
                ],
              ]
            );
          }

          await db.query(
            'DELETE FROM "RateLimit" WHERE identifier=$1 OR identifier LIKE $2 OR identifier LIKE $3',
            [`ip_attempts:${ip}`, `ip:${ip}:%`, `ip:${ip},%:%`]
          );
          await restoreRateLimits(db, sharedRates, rates);
          assert.deepEqual(
            await readCarts(),
            carts,
            'Synthetic cart baseline changed.'
          );
          assert.deepEqual(
            await readBuyerItems(),
            items,
            'Synthetic cart items were not restored.'
          );
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      await db.end();
    }
  },
});

function expectResponse(response: Response | null, status?: number) {
  if (!response) throw new Error('Navigation did not return an HTTP response.');
  if (status === undefined ? response.ok() : response.status() === status)
    return;

  // A response event provides status before Chromium can reliably supply a body.
  const { pathname } = new URL(response.url());
  throw new Error(
    `${response.request().method()} ${pathname} returned HTTP ${response.status()}${status === undefined ? '' : ` (expected ${status})`}`
  );
}

export async function openPage(page: Page, locale: Locale, route = '') {
  expectResponse(await page.goto(`/${locale}${route}`), 200);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    locale === 'fa' ? 'rtl' : 'ltr'
  );
  // The language switcher and cart render after the global navigation hydrates.
  await expect(
    page.locator('[data-site-navbar]').getByRole('link', {
      name: new RegExp(messages[locale].navigation.cart),
    })
  ).toBeVisible();
  await expectStreamed(page);
}

// React streams late content into hidden containers before moving it into
// place. Until then a field can be in the document twice.
async function expectStreamed(page: Page) {
  await expect(page.locator('div[hidden][id^="S:"]')).toHaveCount(0);
}

export async function reloadPage(page: Page) {
  expectResponse(await page.reload(), 200);
  await expectStreamed(page);
}

export async function signIn(
  page: Page,
  locale: Locale,
  role: Role | { email: string; password: string },
  destination: string
) {
  await openPage(
    page,
    locale,
    `/auth/login?callbackUrl=${encodeURIComponent(destination)}`
  );
  await completeSignIn(page, locale, destination, role);
}

// Exercise the actual login link and its callback without rewriting the URL.
export async function completeSignIn(
  page: Page,
  locale: Locale,
  destination: string,
  role: Role | { email: string; password: string } = 'buyer'
) {
  await expect(page).toHaveURL(
    url =>
      url.pathname === `/${locale}/auth/login` &&
      url.searchParams.get('callbackUrl') === destination
  );
  const credentials = typeof role === 'string' ? seededCredentials(role) : role;
  await page
    .getByLabel(messages[locale].auth.email, { exact: true })
    .fill(credentials.email);
  try {
    await page
      .getByLabel(messages[locale].auth.password, { exact: true })
      .fill(credentials.password);
  } catch {
    throw new Error('Could not fill the synthetic password field.');
  }
  await page
    .getByRole('button', { name: messages[locale].auth.login, exact: true })
    .click();
  await expect(page).toHaveURL(
    url => url.pathname + url.search === destination
  );
}

function seededCredentials(role: Role) {
  const file = path.join(localDir, 'credentials.json');
  if (statSync(file).mode & 0o077)
    throw new Error(
      'Synthetic credentials require owner-only file permissions.'
    );
  const { password } = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof password !== 'string' || !password)
    throw new Error('Synthetic password is missing. Run npm run setup.');
  return { email: email(role), password };
}

export async function addToCart(page: Page, locale: Locale) {
  const login = Promise.withResolvers<never>();
  const onNavigation = (frame: Frame) => {
    if (frame !== page.mainFrame()) return;
    const { pathname } = new URL(frame.url());
    if (/^\/(?:(?:en|fa)\/)?auth\/login\/?$/.test(pathname)) {
      login.reject(
        new Error(
          `Add to cart reached ${pathname} while waiting for POST /api/cart. Expected a signed-in buyer.`
        )
      );
    }
  };

  page.on('framenavigated', onNavigation);
  try {
    const [added] = await Promise.all([
      Promise.race([
        login.promise,
        page.waitForResponse(
          response =>
            new URL(response.url()).pathname === '/api/cart' &&
            response.request().method() === 'POST'
        ),
      ]),
      page
        .getByRole('button', {
          name: messages[locale].product.addToCart,
          exact: true,
        })
        .click(),
    ]);
    expectResponse(added);
  } finally {
    page.off('framenavigated', onNavigation);
  }
}

export async function fillSeededCart(
  page: Page,
  scenario: Scenario,
  locale: Locale
) {
  scenario.useSeededCart();
  await signIn(page, locale, 'buyer', `/${locale}/product/${seededBowl}`);
  await addToCart(page, locale);
}

export async function openPendingMaker(
  page: Page,
  operator: Page,
  scenario: Scenario,
  locale: Locale
) {
  const t = messages[locale];
  const credentials = {
    email: scenario.sellerEmail,
    password: randomBytes(18).toString('base64url') + 'Aa7!',
  };
  const shopName =
    locale === 'fa' ? 'کارگاه سفال آبی' : `Synthetic studio ${scenario.search}`;
  const displayName = 'Synthetic Maker';
  await openPage(page, locale, '/sell');
  await page
    .getByRole('main')
    .getByRole('link', { name: t.sell.getStarted })
    .click();
  await expect(page).toHaveURL(`/${locale}/auth/register?role=seller`);
  const form = page.getByRole('main').locator('form');
  await form.getByLabel(t.auth.name, { exact: true }).fill('Synthetic Seller');
  await form.getByLabel(t.auth.email, { exact: true }).fill(credentials.email);
  await expect(form.getByRole('radio', { name: t.auth.seller })).toBeChecked();
  await form.getByLabel(t.auth.shopName, { exact: true }).fill(shopName);
  await form.getByLabel(t.auth.displayName, { exact: true }).fill(displayName);
  try {
    await form
      .getByLabel(t.auth.password, { exact: true })
      .fill(credentials.password);
    await form
      .getByLabel(t.auth.confirmPassword, { exact: true })
      .fill(credentials.password);
  } catch {
    throw new Error(
      'Could not fill the synthetic registration password fields.'
    );
  }
  const [registered] = await Promise.all([
    page.waitForResponse(
      res =>
        new URL(res.url()).pathname === '/api/auth/register' &&
        res.request().method() === 'POST'
    ),
    form.getByRole('button', { name: t.auth.register, exact: true }).click(),
  ]);
  expectResponse(registered);
  await expect(page).toHaveURL(`/${locale}/seller`);
  await expect(
    page.getByRole('heading', { name: t.seller.dashboard, exact: true })
  ).toBeVisible();
  const main = page.getByRole('main');
  await expect(
    main.getByText(t.seller.manualVerificationDescription)
  ).toBeVisible();
  await expect(main.locator('a[href$="/onboarding"]')).toHaveCount(0);
  await openPage(page, locale, '/seller/products');
  await expect(main.getByRole('search')).toHaveCount(0);
  const empty = main
    .getByRole('heading', { name: t.seller.noProductsYet })
    .locator('..');
  await expect(
    empty.getByRole('link', { name: t.seller.addProduct })
  ).toHaveAttribute('href', `/${locale}/seller/products/new`);
  await openPage(page, locale, '/seller/onboarding');
  await expect(page).toHaveURL(`/${locale}/seller`);
  await expect(
    main.getByText(t.seller.manualVerificationDescription)
  ).toBeVisible();
  await page
    .getByRole('link', { name: t.seller.updateProfile, exact: true })
    .click();
  const bio = 'I make synthetic ceramics for the local browser tests.';
  const fullName = 'Synthetic Private Account Name';
  await page.getByLabel(t.seller.fullName, { exact: true }).fill(fullName);
  const website = page.getByLabel(t.seller.website, { exact: true });
  await expect(website).toHaveValue('');
  await page.getByLabel(t.seller.bio, { exact: true }).fill(bio);
  const [saved] = await Promise.all([
    page.waitForResponse(
      res =>
        new URL(res.url()).pathname === '/api/seller/profile' &&
        res.request().method() === 'PUT'
    ),
    page
      .getByRole('button', { name: t.seller.updateProfile, exact: true })
      .click(),
  ]);
  expectResponse(saved);
  await reloadPage(page);
  await expect(page.getByLabel(t.seller.fullName, { exact: true })).toHaveValue(
    fullName
  );
  await expect(page.getByLabel(t.seller.bio, { exact: true })).toHaveValue(bio);
  await expect(website).toHaveValue('');
  const shop = await scenario.readSellerShop();
  expect(shop.displayName).toBe(displayName);
  const address = `/${locale}/shop/${shop.handle}`;
  await expect(page.locator(`a[href="${address}"]`)).toHaveCount(0);
  await expect(
    page.getByText(new URL(address, page.url()).href, { exact: true })
  ).toBeVisible();
  await expect(page.getByText(t.seller.shopAddressPending)).toBeVisible();

  await signIn(operator, locale, 'admin', `/${locale}/admin/sellers`);
  await expectStreamed(operator);
  const search = operator.getByRole('main').getByRole('searchbox', {
    name: t.admin.searchSellers,
    exact: true,
  });
  await search.fill(shopName);
  await search.press('Enter');
  await expect(operator).toHaveURL(
    url => url.searchParams.get('q') === shopName
  );
  await expect(
    operator.getByRole('heading', { name: shopName, exact: true })
  ).toBeVisible();
  await operator.getByRole('link').filter({ hasText: shopName }).click();
  return { shop, address, fullName, shopName };
}

export async function onboardSeller(
  page: Page,
  operator: Page,
  scenario: Scenario,
  locale: Locale
) {
  const t = messages[locale];
  const { shop, address, fullName, shopName } = await openPendingMaker(
    page,
    operator,
    scenario,
    locale
  );
  await operator
    .getByLabel(t.admin.makerMessage)
    .fill('Verified synthetic artisan for browser tests.');
  const [verified] = await Promise.all([
    operator.waitForResponse(
      res =>
        new URL(res.url()).pathname === '/api/admin/sellers/verify' &&
        res.request().method() === 'POST'
    ),
    operator.getByRole('button', { name: t.admin.verify, exact: true }).click(),
  ]);
  expectResponse(verified);
  await expect(operator.getByLabel(t.admin.makerMessage)).toHaveCount(0);
  await expect(
    operator.getByText(t.admin.makerStatus.APPROVED, { exact: true })
  ).toBeVisible();
  await reloadPage(page);
  await expect(page.locator(`a[href="${address}"]`)).toBeVisible();
  await expect(page.getByText(t.seller.shopAddressPending)).toHaveCount(0);
  return { ...shop, fullName, shopName };
}

export async function updateListing(
  page: Page,
  locale: Locale,
  editPath: string,
  description: string
) {
  const t = messages[locale].seller;
  await openPage(page, locale, editPath.slice(locale.length + 1));
  await page
    .getByLabel(t.productDescription, { exact: true })
    .fill(description);
  const [updated] = await Promise.all([
    page.waitForResponse(
      res =>
        /^\/api\/seller\/products\/[^/]+$/.test(new URL(res.url()).pathname) &&
        res.request().method() === 'PUT'
    ),
    page.getByRole('button', { name: t.updateProduct, exact: true }).click(),
  ]);
  expectResponse(updated);
  await expect(page).toHaveURL(`/${locale}/seller/products`);
}

export async function createListing(
  page: Page,
  scenario: Scenario,
  locale: Locale
) {
  const t = messages[locale];
  await openPage(page, locale, '/seller');
  await expect(
    page.getByRole('heading', { name: t.seller.dashboard })
  ).toBeVisible();
  await page
    .getByRole('link', { name: new RegExp(t.seller.manageProducts) })
    .click();
  await page
    .locator(`a[href="/${locale}/seller/products/new"]`)
    .first()
    .click();
  await expect(
    page.getByRole('heading', { name: t.seller.addProduct })
  ).toBeVisible();
  await page
    .getByLabel(t.seller.productTitle, { exact: true })
    .fill(scenario.title);
  await page
    .getByLabel(t.seller.productDescription, { exact: true })
    .fill('A synthetic handmade bowl for local browser testing.');
  await page.getByLabel(t.seller.productPrice).fill('100000');
  await page.getByLabel(t.seller.productStock).fill('3');
  await page
    .getByRole('radio', { name: t.categories.ceramics, exact: true })
    .check();

  // Cloudinary is disabled locally. DevTools can omit disk-backed file bytes
  // from multipart request data, so verify the selected file on the input.
  const session = await page.request.get('/api/auth/session');
  expect(session.ok()).toBe(true);
  const { user } = await session.json();
  expect(user.role).toBe('SELLER');
  expect([scenario.sellerEmail, email('seller')]).toContain(user.email);
  const photo = scenario.listingPhoto(user.id);
  const uploadUrl = new URL('/api/upload/image', page.url()).href;
  await page.route(uploadUrl, route =>
    route.fulfill({
      json: {
        url: photo,
        publicId: productPhotoOwnerPrefix(user.id) + 'synthetic-bowl',
      },
    })
  );
  const imageName = path.basename(imagePath);
  const files = [imageName, 'synthetic-bowl-detail.png'].map(name => ({
    name,
    mimeType: 'image/png',
    buffer: fixtureImage,
  }));
  const input = page.locator('input[type="file"]');
  const uploads: Response[] = [];
  await Promise.all([
    page.waitForResponse(response => {
      if (response.url() !== uploadUrl) return false;
      uploads.push(response);
      return uploads.length === files.length;
    }),
    (async () => {
      await input.setInputFiles(files);
      // The shared fixture is only 48 pixels wide.
      for (const { name } of files) {
        const choice = page.getByRole('group', { name, exact: true });
        await choice.getByRole('button', { name: t.seller.useAnyway }).click();
        await expect(choice).toHaveCount(0);
      }
    })(),
  ]);
  for (const uploaded of uploads) {
    expectResponse(uploaded);
    expect(uploaded.request().method()).toBe('POST');
    expect(uploaded.request().headers()['content-type']).toMatch(
      /^multipart\/form-data;\s*boundary=/i
    );
  }
  const selectedFile = await input.evaluate(
    async (element: HTMLInputElement) => {
      const file = element.files?.[0];
      if (!file) return null;
      return {
        name: file.name,
        type: file.type,
        bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      };
    }
  );
  expect(selectedFile).toEqual({
    name: imageName,
    type: 'image/png',
    bytes: Array.from(fixtureImage),
  });
  // File names never become descriptions; the maker writes them.
  const dialog = page.getByRole('dialog');
  for (const [index, { name }] of files.entries()) {
    const row = page.getByRole('main').getByRole('listitem').nth(index);
    await expect(row.getByRole('img', { name, exact: true })).toHaveCount(0);
    await row
      .getByRole('button', { name: t.seller.describePhoto, exact: true })
      .click();
    await dialog.getByLabel(t.seller.photoDescription).fill(name);
    await dialog
      .getByRole('button', { name: t.seller.saveAlt, exact: true })
      .click();
    await expect(row.getByRole('img', { name, exact: true })).toBeVisible();
  }

  const [response] = await Promise.all([
    page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/seller/products' &&
        response.request().method() === 'POST'
    ),
    page
      .getByRole('button', { name: t.seller.createProduct, exact: true })
      .click(),
  ]);
  expectResponse(response);
  await expect(page).toHaveURL(`/${locale}/seller/products`);
  const listing = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: scenario.title, exact: true }),
  });
  const view = listing.getByRole('link', { name: t.seller.view, exact: true });
  await expect(listing).toBeVisible();
  await expect(view).toHaveCount(0);
  const editLink = listing.getByRole('link', {
    name: t.seller.edit,
    exact: true,
  });
  const editPath = await editLink.getAttribute('href');
  const productId = editPath?.match(
    new RegExp(`^/${locale}/seller/products/([^/?#]+)/edit$`)
  )?.[1];
  if (!editPath || !productId)
    throw new Error('The seller listing did not link to its editor.');
  // The form navigates without reading its response, so ask the API instead.
  const saved = await page.request.get(`/api/seller/products/${productId}/get`);
  expect(saved.ok()).toBe(true);
  const { slug } = await saved.json();
  expect(slug).toContain(scenario.search);
  await scenario.waitForReview(slug);
  return { slug, editPath, productId };
}
