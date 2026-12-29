import path from 'node:path';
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

for (const locale of locales) {
  const t = messages[locale];
  test(`${locale} full-page audit screenshots`, async ({
    scenario,
  }, testInfo) => {
    const directory = process.env.KK_E2E_SCREENS;
    if (!directory) throw new Error('Run npm run test:e2e:screens.');
    const capture = async (
      page: Awaited<ReturnType<typeof scenario.newPage>>,
      name: string
    ) => {
      await page.evaluate(async () => {
        for (const image of document.images) image.loading = 'eager';
        await Promise.all([
          document.fonts.ready,
          ...Array.from(document.images, image =>
            image.decode().catch(() => {})
          ),
        ]);
      });
      await page.screenshot({
        path: path.join(
          directory,
          testInfo.project.name,
          locale,
          name + '.png'
        ),
        fullPage: true,
        animations: 'disabled',
      });
    };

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
      await capture(storefront, name);
    }

    await fillSeededCart(storefront, scenario, locale);
    await openPage(storefront, locale, '/cart');
    await expect(
      storefront.getByRole('link', { name: t.cart.proceedToCheckout })
    ).toBeVisible();
    await capture(storefront, 'cart');
    await openPage(storefront, locale, '/checkout');
    await expect(
      storefront.getByText('Synthetic address; not deliverable')
    ).toBeVisible();
    await capture(storefront, 'checkout');

    const seller = await scenario.newPage();
    await signIn(seller, locale, 'seller', `/${locale}/seller`);
    await createListing(seller, scenario, locale);
    await openPage(seller, locale, '/seller');
    await expect(
      seller.getByRole('heading', { name: t.seller.recentProducts })
    ).toBeVisible();
    await capture(seller, 'seller-dashboard');

    const operator = await scenario.newPage();
    await signIn(operator, locale, 'admin', `/${locale}/admin/moderation`);
    await expect(
      operator.getByRole('heading', { name: scenario.title, exact: true })
    ).toBeVisible();
    await capture(operator, 'admin-moderation');
  });
}
