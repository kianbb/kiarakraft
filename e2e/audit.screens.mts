import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import {
  createListing,
  expect,
  fillSeededCart,
  locales,
  messages,
  openPage,
  seededBowl,
  signIn,
  test,
} from './support.mjs';

async function capture(
  page: Page,
  testInfo: TestInfo,
  locale: string,
  name: string
) {
  const directory = process.env.KK_E2E_SCREENS;
  if (!directory) throw new Error('Run npm run test:e2e:screens.');
  await page.evaluate(async () => {
    for (const image of document.images) image.loading = 'eager';
    await Promise.all([
      document.fonts.ready,
      ...Array.from(document.images, image => image.decode().catch(() => {})),
    ]);
  });
  await page.screenshot({
    path: path.join(directory, testInfo.project.name, locale, name + '.png'),
    fullPage: true,
    animations: 'disabled',
  });
}

for (const locale of locales) {
  const t = messages[locale];
  test(`${locale} full-page audit screenshots`, async ({
    scenario,
    isMobile,
  }, testInfo) => {
    const storefront = await scenario.newPage();
    for (const [name, route, heading] of [
      ['home', '', t.home.hero.heading],
      ['explore', '/explore', t.explore.title],
      [
        'product',
        `/product/${seededBowl}`,
        locale === 'fa' ? 'کاسه سفالی نمونه' : 'Synthetic Ceramic Bowl',
      ],
      ['shop', '/shop/synthetic-studio', 'Synthetic Studio'],
      ['login', '/auth/login', t.auth.login],
    ]) {
      await openPage(storefront, locale, route);
      await expect(
        storefront
          .getByRole('main')
          .getByRole('heading', { name: heading, exact: true })
      ).toBeVisible();
      await capture(storefront, testInfo, locale, name);

      if (name === 'home') {
        const nav = storefront.getByRole('navigation', {
          name: t.navigation.mainNavigation,
        });
        await expect(nav.getByRole('searchbox')).toBeVisible();
        await expect(
          nav.getByRole('link', { name: t.navigation.brand })
        ).toBeVisible();
        await expect(storefront.getByRole('contentinfo')).toContainText(
          'support@example.invalid'
        );
        expect(
          await storefront.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth
          )
        ).toBe(true);

        if (isMobile) {
          const menu = nav.getByRole('button', {
            name: t.navigation.toggleMenu,
          });
          await menu.click();
          await expect(menu).toHaveAttribute('aria-expanded', 'true');
          await expect(
            nav.getByRole('link', { name: t.navigation.login })
          ).toBeVisible();
          await expect(
            nav.getByRole('link', { name: t.navigation.sellOnKiaraKraft })
          ).toBeVisible();
          await capture(storefront, testInfo, locale, 'home-menu');
          await menu.press('Escape');
          await expect(menu).toHaveAttribute('aria-expanded', 'false');
          await expect(menu).toBeFocused();
        }
      }
    }

    await fillSeededCart(storefront, scenario, locale);
    await openPage(storefront, locale, '/cart');
    await expect(
      storefront.getByRole('link', { name: t.cart.proceedToCheckout })
    ).toBeVisible();
    await capture(storefront, testInfo, locale, 'cart');
    await openPage(storefront, locale, '/checkout');
    await expect(
      storefront.getByText('Synthetic address; not deliverable')
    ).toBeVisible();
    await capture(storefront, testInfo, locale, 'checkout');

    const seller = await scenario.newPage();
    await signIn(seller, locale, 'seller', `/${locale}/seller`);
    const { productId } = await createListing(seller, scenario, locale);
    await scenario.addSellerOrders(productId);
    await openPage(seller, locale, '/seller');
    await expect(
      seller.getByRole('heading', { name: t.seller.recentProducts })
    ).toBeVisible();
    await capture(seller, testInfo, locale, 'seller-dashboard');
    for (const section of ['products', 'orders'] as const) {
      await openPage(seller, locale, `/seller/${section}`);
      await expect(
        seller.getByRole('main').getByRole('article').first()
      ).toBeVisible();
      await capture(seller, testInfo, locale, `seller-${section}`);
    }

    for (const section of ['profile', 'onboarding']) {
      await openPage(seller, locale, `/seller/${section}`);
      await capture(seller, testInfo, locale, `seller-${section}`);
    }

    const operator = await scenario.newPage();
    await signIn(operator, locale, 'admin', `/${locale}/admin/moderation`);
    await expect(
      operator.getByRole('heading', { name: scenario.title, exact: true })
    ).toBeVisible();
    await capture(operator, testInfo, locale, 'admin-moderation');
  });

  test(`${locale} after purchase screenshots`, async ({
    scenario,
  }, testInfo) => {
    await scenario.addBowlListing(5);
    await scenario.addPurchase();
    const page = await scenario.newPage();
    const path = `/account/orders/${scenario.search}`;
    await signIn(page, locale, 'buyer', `/${locale}${path}/return`);
    await expect(page.getByRole('main').getByRole('radio')).toBeChecked();
    await capture(page, testInfo, locale, 'return');
    await openPage(page, locale, path + '/review');
    await page.getByRole('main').getByRole('radio').nth(3).check();
    await capture(page, testInfo, locale, 'review');
    await openPage(page, locale, '/account/wishlist');
    await expect(
      page.getByText(t.cart.unavailable, { exact: true })
    ).toBeVisible();
    await capture(page, testInfo, locale, 'wishlist');
  });

  test(`${locale} components gallery screenshot`, async ({
    page,
  }, testInfo) => {
    const components = t.components;
    const response = await page.goto(`/${locale}/dev/components`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('html')).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: components.title,
        exact: true,
      })
    ).toBeVisible();
    await expect(
      page.getByText(locale === 'fa' ? '۴۸۵٬۰۰۰' : '485,000', {
        exact: false,
      })
    ).toBeVisible();
    await capture(page, testInfo, locale, 'design-components');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);

    const region = page.getByRole('combobox', { name: components.region });
    await region.focus();
    await region.press('Space');
    await expect(page.getByRole('listbox')).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await page.getByRole('option', { name: components.firstRegion }).click();
    await expect(region).toContainText(components.firstRegion);
  });
}
