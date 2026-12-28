import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import type { Cart, CartItem, RateLimit } from '@prisma/client';
import { localDir, root } from '../scripts/dev/environment.mjs';
import { browserTarget } from '../scripts/dev/browser-target.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';
import fa from '../locales/fa.json' with { type: 'json' };
import en from '../locales/en.json' with { type: 'json' };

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
const imageUrl =
  'https://res.cloudinary.com/kiarakraft-e2e/image/upload/synthetic-bowl.png';

type Scenario = {
  title: string;
  search: string;
  newPage: () => Promise<Page>;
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
    const [a, b, c, suffix] = randomBytes(4);
    const ip = `127.${a}.${b}.${c}`;
    const search = `fixture${randomBytes(6).toString('hex')}${suffix}`;
    const title = `Synthetic ceramic bowl ${search}`;
    const contexts: BrowserContext[] = [];
    let usesSeededCart = false;
    const sharedRates = [
      ...roles.flatMap(role => [
        `account_lock:${email(role)}`,
        `login_attempts:${email(role)}`,
      ]),
      'user:kk_local_seller:/api/seller/products',
    ];

    const db = await connectLocal(env.DATABASE_URL, env.KK_DATABASE_KIND);
    try {
      await verifyIdentity(db, env.KK_DATABASE_KIND);
      const readCarts = async () =>
        (
          await db.query<Cart>(
            'SELECT * FROM "Cart" WHERE "userId" = ANY($1::text[]) ORDER BY id',
            [userIds]
          )
        ).rows;
      const readBuyerItems = async () =>
        (
          await db.query<CartItem>(
            'SELECT i.* FROM "CartItem" i JOIN "Cart" c ON c.id=i."cartId" WHERE c."userId"=$1 ORDER BY i.id',
            [buyer]
          )
        ).rows;
      const readRates = async () =>
        (
          await db.query<RateLimit>(
            'SELECT * FROM "RateLimit" WHERE identifier=ANY($1::text[]) ORDER BY id',
            [sharedRates]
          )
        ).rows;

      const carts = await readCarts();
      const items = await readBuyerItems();
      const rates = await readRates();
      const existingBuyerCart = carts.find(cart => cart.userId === buyer);
      if (existingBuyerCart && items.length > 0) {
        await db.query('DELETE FROM "CartItem" WHERE "cartId"=$1', [
          existingBuyerCart.id,
        ]);
      }
      try {
        await runScenario({
          title,
          search,
          useSeededCart: () => {
            usesSeededCart = true;
          },
          expectNotification: async (orderId, type) => {
            await expect
              .poll(async () =>
                (
                  await db.query(
                    'SELECT channel FROM "NotificationLog" WHERE "userId"=$1 AND data->>\'orderId\'=$2 AND type=$3 ORDER BY channel',
                    [buyer, orderId, type]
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
            await context.route('**/*', async route => {
              const url = new URL(route.request().url());
              const source =
                url.pathname === '/_next/image'
                  ? url.searchParams.get('url')
                  : null;
              if (
                url.href === imageUrl ||
                source === imageUrl ||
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
        await Promise.all(contexts.map(context => context.close()));
        await db.query('BEGIN');
        try {
          const products = (
            await db.query<{ id: string }>(
              'SELECT id FROM "Product" WHERE "sellerId"=$1 AND title=$2',
              [seller, title]
            )
          ).rows.map(row => row.id);
          const orders = (
            await db.query<{ id: string }>(
              'SELECT DISTINCT o.id FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id WHERE o."userId"=$1 AND o."addressId"=$2 AND i."productId"=ANY($3::text[])',
              [buyer, 'kk_local_address', products]
            )
          ).rows.map(row => row.id);
          await db.query(
            'DELETE FROM "NotificationLog" WHERE "userId"=$1 AND data->>\'orderId\'=ANY($2::text[])',
            [buyer, orders]
          );
          for (const table of ['Payment', 'OrderShipping', 'OrderItem']) {
            await db.query(
              `DELETE FROM "${table}" WHERE "orderId"=ANY($1::text[])`,
              [orders]
            );
          }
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
              'INSERT INTO "CartItem" (id, "cartId", "productId", quantity) VALUES ($1,$2,$3,$4)',
              [item.id, item.cartId, item.productId, item.quantity]
            );
          }

          for (const table of ['ListingImage', 'ProductTranslation']) {
            await db.query(
              `DELETE FROM "${table}" WHERE "productId"=ANY($1::text[])`,
              [products]
            );
          }
          await db.query(
            'DELETE FROM "AuditLog" WHERE "targetId"=ANY($1::text[])',
            [products]
          );
          await db.query(
            'DELETE FROM "Product" WHERE id=ANY($1::text[]) AND "sellerId"=$2',
            [products, seller]
          );

          await db.query(
            'DELETE FROM "RateLimit" WHERE identifier=ANY($1::text[]) OR identifier=$2 OR identifier LIKE $3 OR identifier LIKE $4',
            [sharedRates, `ip_attempts:${ip}`, `ip:${ip}:%`, `ip:${ip},%:%`]
          );
          for (const rate of rates) {
            await db.query(
              'INSERT INTO "RateLimit" (id, identifier, count, "resetTime", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6)',
              [
                rate.id,
                rate.identifier,
                rate.count,
                rate.resetTime,
                rate.createdAt,
                rate.updatedAt,
              ]
            );
          }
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
          assert.deepEqual(
            await readRates(),
            rates,
            'Synthetic rate limits were not restored.'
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

export async function openPage(page: Page, locale: Locale, route = '') {
  const response = await page.goto(`/${locale}${route}`);
  expect(response?.status()).toBe(200);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    locale === 'fa' ? 'rtl' : 'ltr'
  );
  // The language switcher and cart render after the global navigation hydrates.
  await expect(
    page.getByRole('link', {
      name: new RegExp(messages[locale].navigation.cart),
    })
  ).toBeVisible();
}

export async function signIn(
  page: Page,
  locale: Locale,
  role: Role,
  destination: string
) {
  const file = path.join(localDir, 'credentials.json');
  if (statSync(file).mode & 0o077)
    throw new Error(
      'Synthetic credentials require owner-only file permissions.'
    );
  const { password } = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof password !== 'string' || !password)
    throw new Error('Synthetic password is missing. Run npm run setup.');
  await openPage(
    page,
    locale,
    `/auth/login?callbackUrl=${encodeURIComponent(destination)}`
  );
  await page
    .getByLabel(messages[locale].auth.email, { exact: true })
    .fill(email(role));
  try {
    await page
      .getByLabel(messages[locale].auth.password, { exact: true })
      .fill(password);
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

export async function addToCart(page: Page, locale: Locale) {
  const [added] = await Promise.all([
    page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/cart' &&
        response.request().method() === 'POST'
    ),
    page
      .getByRole('button', {
        name: messages[locale].product.addToCart,
        exact: true,
      })
      .click(),
  ]);
  expect(added.ok(), 'The cart API accepted the product').toBe(true);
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

export async function createListing(
  page: Page,
  scenario: Scenario,
  locale: Locale
) {
  const t = messages[locale];
  await signIn(page, locale, 'seller', `/${locale}/seller`);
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
  await page.getByRole('main').getByRole('combobox').click();
  await page
    .getByRole('option', { name: t.categories.ceramics, exact: true })
    .click();

  // Cloudinary is disabled locally. DevTools can omit disk-backed file bytes
  // from multipart request data, so verify the selected file on the input.
  const uploadUrl = new URL('/api/upload/image', page.url()).href;
  await page.route(uploadUrl, route =>
    route.fulfill({
      json: { url: imageUrl, publicId: 'synthetic-bowl' },
    })
  );
  const imageName = path.basename(imagePath);
  const input = page.locator('input[type="file"]');
  const [uploaded] = await Promise.all([
    page.waitForResponse(uploadUrl),
    input.setInputFiles(imagePath),
  ]);
  expect(uploaded.ok(), 'The upload stub returned a successful response').toBe(
    true
  );
  expect(uploaded.request().method()).toBe('POST');
  expect(uploaded.request().headers()['content-type']).toMatch(
    /^multipart\/form-data;\s*boundary=/i
  );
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
  await expect(
    page.getByRole('img', { name: imageName, exact: true })
  ).toBeVisible();

  const [response] = await Promise.all([
    page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/seller/products' &&
        response.request().method() === 'POST'
    ),
    page
      .getByRole('button', { name: t.seller.createProductNoAI, exact: true })
      .click(),
  ]);
  expect(
    response.ok(),
    'The seller product API accepted the submitted listing'
  ).toBe(true);
  await expect(page).toHaveURL(`/${locale}/seller/products`);
  const listing = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: scenario.title, exact: true }),
  });
  const view = listing.getByRole('link', { name: t.seller.view, exact: true });
  await expect(view).toBeVisible();
  const href = await view.getAttribute('href');
  const productPrefix = `/${locale}/product/`;
  if (!href || !href.startsWith(productPrefix)) {
    throw new Error(
      'The seller listing did not link to its localized product page.'
    );
  }
  const slug = href.slice(productPrefix.length);
  expect(slug).toContain(scenario.search);
  return slug;
}
