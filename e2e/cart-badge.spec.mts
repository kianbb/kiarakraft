import {
  expect,
  locales,
  messages,
  openPage,
  seededBowl,
  test,
} from './support.mjs';

for (const locale of locales) {
  const t = messages[locale];
  const cartLink = `[data-site-navbar] a[href="/${locale}/cart"]`;

  test(`${locale} signed-out navigation makes no cart requests`, async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/cart')
        requests.push(request.method());
    });
    await openPage(page, locale, `/product/${seededBowl}`);
    // This control stays disabled until the session resolves.
    await expect(
      page.getByRole('button', { name: t.product.addToCart, exact: true })
    ).toBeEnabled();
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('cart:updated'));
    });
    await expect(page.locator(cartLink)).toHaveAccessibleName(
      t.navigation.cart
    );
    expect(requests).toEqual([]);
  });

  test(`${locale} cart badge survives a failed refresh only for the same user`, async ({
    page,
  }) => {
    let id = 'first-buyer';
    let fail = false;
    await page.route('**/api/auth/session', route =>
      route.fulfill({
        json: {
          user: { id, email: `${id}@kiarakraft.invalid`, role: 'BUYER' },
        },
      })
    );
    await page.route('**/api/cart', route =>
      fail
        ? route.fulfill({ status: 429, json: { error: 'Rate limit exceeded' } })
        : route.fulfill({ json: [{ quantity: 1 }, { quantity: 2 }] })
    );
    await openPage(page, locale);
    const cart = page.locator(cartLink);
    const badge = cart.getByText(new Intl.NumberFormat(locale).format(3), {
      exact: true,
    });
    await expect(badge).toBeVisible();

    fail = true;
    const refresh = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/cart' &&
        response.status() === 429
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await (await refresh).finished();
    // Allow React to render any change caused by the failed response.
    await page.evaluate(
      () =>
        new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    await expect(badge).toBeVisible();

    id = 'second-buyer';
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange'))
    );
    await expect(page.locator('#site-user-menu')).toContainText(
      `${id}@kiarakraft.invalid`
    );
    await expect(cart).toHaveAccessibleName(t.navigation.cart);
  });
}
