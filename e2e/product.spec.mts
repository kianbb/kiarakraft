import { checkLayout } from './layout.mjs';
import type { Page } from '@playwright/test';
import {
  addToCart,
  completeSignIn,
  expect,
  locales,
  messages,
  openPage,
  seededBowl,
  signIn,
  test,
} from './support.mjs';

async function expectProductToFit(page: Page, isMobile: boolean) {
  const main = page.getByRole('main');
  const checkWidth = async () =>
    expect(
      await main.evaluate(element => element.scrollWidth <= element.clientWidth)
    ).toBe(true);

  for (const width of isMobile ? [360, 390] : [1280]) {
    await page.setViewportSize({ width, height: 844 });
    await checkWidth();
    const largeText = await page.addStyleTag({
      content: 'html { font-size: 32px }',
    });
    await checkWidth();
    await largeText.evaluate(element =>
      element.parentNode?.removeChild(element)
    );
  }
}

for (const locale of locales) {
  const t = messages[locale].product;
  const number = new Intl.NumberFormat(locale);

  test(`${locale} missing product has a localized 404 and a way home`, async ({
    page,
    isMobile,
  }) => {
    const response = await page.goto(
      `/${locale}/product/missing-synthetic-product`
    );
    expect(response?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(
      page.locator('meta[name="robots"][content*="noindex"]').first()
    ).toBeAttached();
    const main = page.getByRole('main');
    const shop = messages[locale].shop;
    await expect(
      main.getByRole('heading', { level: 1, name: t.notFound, exact: true })
    ).toBeVisible();
    await expect(main.getByText(t.notFoundDescription)).toBeVisible();
    await expect(main.getByRole('link', { name: shop.browse })).toHaveAttribute(
      'href',
      `/${locale}/explore`
    );
    await expect(
      main.getByRole('link', { name: shop.notFound.home })
    ).toHaveAttribute('href', `/${locale}`);
    await checkLayout(page, isMobile);
  });

  test(`${locale} saving a product confirms sign-out and returns after login`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    const path = `/product/${seededBowl}`;
    await page.route('**/api/auth/session', route => route.abort('failed'));
    await openPage(page, locale, path);
    const save = page
      .getByRole('main')
      .getByRole('button', { name: t.addToWishlist, exact: true })
      .first();
    await save.click();
    await expect(
      page
        .locator('[data-sonner-toast]')
        .filter({ hasText: messages[locale].auth.connectionFailed })
    ).toBeVisible();
    await expect(page).toHaveURL(`/${locale}${path}`);
    await page.unroute('**/api/auth/session');
    await save.click();
    await completeSignIn(page, locale, `/${locale}${path}`);
    await expect(save).toBeEnabled();
  });

  test(`${locale} a late wishlist session response cannot redirect the next page`, async ({
    page,
  }) => {
    await openPage(page, locale, `/product/${seededBowl}`);
    const save = page
      .getByRole('main')
      .getByRole('button', { name: t.addToWishlist, exact: true })
      .first();
    await expect(save).toBeEnabled();
    // Deliver even if aborted, to cover completion racing with unmount.
    const delayed = await page.evaluateHandle(() => {
      const original = window.fetch;
      const answer = Promise.withResolvers<Response>();
      window.fetch = (input, init) => {
        if (input !== '/api/auth/session') return original(input, init);
        window.fetch = original;
        return answer.promise;
      };
      return () => answer.resolve(Response.json(null));
    });
    await save.click();
    await expect(save).toBeDisabled();
    const home = `/${locale}`;
    await page
      .locator('[data-site-navbar]')
      .getByRole('link', {
        name: messages[locale].navigation.brand,
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(home);
    await delayed.evaluate(release => release());
    // Give the pending continuation and router a chance to run.
    await page.evaluate(
      () =>
        new Promise<void>(done =>
          requestAnimationFrame(() => requestAnimationFrame(() => done()))
        )
    );
    await expect(page).toHaveURL(home);
    await expect(
      page.getByRole('heading', { name: messages[locale].home.hero.heading })
    ).toBeVisible();
  });

  test(`${locale} sold-out product gallery and details`, async ({
    scenario,
    isMobile,
  }) => {
    const slug = await scenario.addBowlListing(0);
    const page = await scenario.newPage();
    await openPage(page, locale, `/product/${slug}`);
    const main = page.getByRole('main');
    const photo = (index: number) =>
      main.getByRole('button', {
        name: t.photoNumber.replace('{number, number}', number.format(index)),
      });
    const cover = main.getByRole('img', {
      name: 'Synthetic cover',
      exact: true,
    });
    await expect(cover).toHaveAttribute('loading', 'eager');
    await expect(cover).toHaveCSS('object-fit', 'contain');
    await expect(photo(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(photo(2).locator('img')).toHaveAttribute('loading', 'lazy');

    await photo(1).focus();
    await page.keyboard.press('Tab');
    await expect(photo(2)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(photo(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(photo(1)).toHaveAttribute('aria-pressed', 'false');
    await expect(cover).toHaveCount(0);
    const detail = main.getByRole('img', {
      name: 'Synthetic detail',
      exact: true,
    });
    await expect(detail).toHaveAttribute('loading', 'lazy');
    await expect
      .poll(() =>
        detail.evaluate((image: HTMLImageElement) => {
          if (!image.naturalWidth) return null;
          return new URL(image.currentSrc).searchParams.get('url');
        })
      )
      .toBe('/categories/woodwork.webp');

    await page.keyboard.press('Tab');
    await expect(photo(3)).toBeFocused();
    await page.keyboard.press('Space');
    const fallback = main.getByRole('img', {
      name: t.photoUnavailable,
      exact: true,
    });
    await expect(fallback).toBeVisible();
    await expect
      .poll(() =>
        fallback.evaluate((image: HTMLImageElement) => image.naturalWidth)
      )
      .toBeGreaterThan(0);

    await expect(main.getByText(t.outOfStock, { exact: true })).toBeVisible();
    await expect(
      main.getByRole('button', { name: t.addToCart, exact: true })
    ).toHaveCount(0);
    await expect(
      main.getByRole('spinbutton', { name: t.quantity })
    ).toHaveCount(0);
    await expect(
      main.getByRole('button', { name: t.addToWishlist, exact: true }).first()
    ).toBeEnabled();
    const description = main.getByText(
      'Synthetic bowl. Second description line.'
    );
    await expect(description).toHaveCSS('white-space', 'pre-line');
    await expect(main.getByRole('region', { name: t.reviews })).toContainText(
      'Synthetic approved review'
    );
    await expect(main.getByText('Synthetic pending review')).toHaveCount(0);
    await expect(
      main
        .getByRole('region', { name: t.relatedProducts })
        .locator(`a[href="/${locale}/product/${seededBowl}"]`)
    ).toBeVisible();

    await expectProductToFit(page, isMobile);
  });

  test(`${locale} product title uses the page language`, async ({ page }) => {
    await openPage(page, locale, `/product/${seededBowl}`);
    await expect(page).toHaveTitle(
      locale === 'fa' ? /کاسه سفالی نمونه/ : /Synthetic Ceramic Bowl/
    );
  });

  test(`${locale} typed quantity reaches the cart with localized feedback`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    scenario.useSeededCart();
    await signIn(page, locale, 'buyer', `/${locale}/product/${seededBowl}`);
    const buy = page.getByRole('button', { name: t.addToCart, exact: true });
    await expect(buy).toBeEnabled();
    const quantity = page.getByRole('spinbutton', { name: t.quantity });
    await expect(quantity).toHaveValue(number.format(1));
    await expect(
      page.getByRole('img', { name: t.photoUnavailable })
    ).toBeVisible();
    await expect(page.getByRole('region', { name: t.reviews })).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: t.relatedProducts })
    ).toHaveCount(0);
    await quantity.fill('۲');
    await expect(quantity).toHaveValue(number.format(2));
    await quantity.fill('۲۲');
    await quantity.press('Tab');
    await expect(quantity).toHaveValue(number.format(2));
    await expectProductToFit(page, isMobile);

    await addToCart(page, locale);
    const toast = page.locator('[data-sonner-toast]');
    await expect(toast.filter({ hasText: t.addedToCart })).toBeVisible();

    const rawError = 'Raw API cart error';
    await page.route('**/api/cart', route =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, json: { error: rawError } })
        : route.fallback()
    );
    await buy.click();
    await expect(toast.filter({ hasText: t.addToCartError })).toBeVisible();
    await expect(page.getByText(rawError)).toHaveCount(0);

    await openPage(page, locale, '/cart');
    const cartQuantity = page.getByRole('spinbutton', { name: t.quantity });
    await expect(cartQuantity).toHaveValue(number.format(2));
    const [saved] = await Promise.all([
      page.waitForResponse(
        response =>
          new URL(response.url()).pathname.startsWith('/api/cart/') &&
          response.request().method() === 'PUT'
      ),
      cartQuantity.fill('٣'),
    ]);
    expect(saved.status()).toBe(200);
    expect((await saved.json()).quantity).toBe(3);
    await expect(cartQuantity).toHaveValue(number.format(3));
    await page.reload();
    await expect(cartQuantity).toHaveValue(number.format(3));
  });
}
