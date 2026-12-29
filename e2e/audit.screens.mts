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
  }, testInfo) => {
    const storefront = await scenario.newPage();
    for (const [name, route, heading] of [
      ['home', '', t.home.hero.title],
      ['explore', '/explore', t.explore.title],
      [
        'product',
        `/product/${seededBowl}`,
        locale === 'fa' ? 'کاسه سفالی نمونه' : 'Synthetic Ceramic Bowl',
      ],
      ['shop', '/shop/synthetic-studio', 'Synthetic Artisan'],
      ['login', '/auth/login', t.auth.login],
    ]) {
      await openPage(storefront, locale, route);
      await expect(
        storefront
          .getByRole('main')
          .getByRole('heading', { name: heading, exact: true })
      ).toBeVisible();
      await capture(storefront, testInfo, locale, name);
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
    await createListing(seller, scenario, locale);
    await openPage(seller, locale, '/seller');
    await expect(
      seller.getByRole('heading', { name: t.seller.recentProducts })
    ).toBeVisible();
    await capture(seller, testInfo, locale, 'seller-dashboard');

    const operator = await scenario.newPage();
    await signIn(operator, locale, 'admin', `/${locale}/admin/moderation`);
    await expect(
      operator.getByRole('heading', { name: scenario.title, exact: true })
    ).toBeVisible();
    await capture(operator, testInfo, locale, 'admin-moderation');
  });

  test(`${locale} design preview screenshots`, async ({ page }, testInfo) => {
    const design = t.designPreview;
    for (const [name, route, heading] of [
      ['design-product', 'design/product', design.bowl.title],
      ['design-home', 'design/home', design.home.title],
      ['design-seller', 'design/seller', design.seller.title],
      ['design-components', 'components', design.components.title],
    ]) {
      const response = await page.goto(`/${locale}/dev/${route}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        locale === 'fa' ? 'rtl' : 'ltr'
      );
      await expect(
        page.getByRole('heading', { level: 1, name: heading, exact: true })
      ).toBeVisible();
      await capture(page, testInfo, locale, name);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      ).toBe(true);
      expect(
        await page.evaluate(() =>
          [...document.images].every(image => image.naturalWidth > 0)
        )
      ).toBe(true);
    }

    const region = page.getByRole('combobox', { name: design.product.region });
    await region.focus();
    await region.press('Space');
    await expect(page.getByRole('listbox')).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await page.getByRole('option', { name: design.maker.location }).click();
    await expect(region).toContainText(design.maker.location);
  });
}
