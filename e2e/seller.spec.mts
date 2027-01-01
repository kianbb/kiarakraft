import { checkLayout } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  openPage,
  signIn,
  test,
} from './support.mjs';

for (const locale of locales) {
  const { seller: t, orders } = messages[locale];

  test(`${locale} seller reviews own items and confirms each change once`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    const productId = await scenario.addBowlListing(3);
    await scenario.addSellerOrders(productId);
    await signIn(page, locale, 'seller', `/${locale}/seller`);
    const main = page.getByRole('main');
    const dialog = page.getByRole('dialog');
    await expect(
      main.getByRole('heading', { name: t.dashboard })
    ).toBeVisible();
    await checkLayout(page, isMobile);
    await expect(
      page.locator(`[data-site-navbar] a[href="/${locale}/sell"]`)
    ).toHaveCount(0);

    await main.getByRole('link', { name: t.manageProducts }).click();
    const product = main
      .getByRole('article')
      .filter({ hasText: scenario.title });
    await expect(product).toBeVisible();
    await checkLayout(page, isMobile);
    let deletes = 0;
    await page.route(`**/api/seller/products/${scenario.search}`, route => {
      expect(route.request().method()).toBe('DELETE');
      deletes++;
      return route.fulfill({
        status: 403,
        json: { error: 'Raw delete error' },
      });
    });
    const remove = product.getByRole('button', { name: t.deleteProduct });
    await remove.click();
    await expect(dialog).toContainText(scenario.title);
    await checkLayout(page, isMobile, '[role="dialog"]');
    await dialog.getByRole('button', { name: t.cancel }).click();
    await expect(remove).toBeFocused();
    expect(deletes).toBe(0);
    await remove.click();
    await dialog.getByRole('button', { name: t.deleteProduct }).click();
    await expect(main.getByRole('alert')).toContainText(t.notAllowed);
    await expect(main).not.toContainText('Raw delete error');
    expect(deletes).toBe(1);
    await expect(product).toBeVisible();

    await openPage(page, locale, '/seller/orders');
    await main
      .getByLabel(t.searchOrders)
      .fill(locale === 'fa' ? 'کاسه' : 'Blue bowl');
    await main.getByLabel(t.filterStatus).selectOption('PAID');
    await main.getByRole('button', { name: t.search, exact: true }).click();
    await expect(
      main.getByRole('link', { name: t.clearFilters })
    ).toBeVisible();
    await expect(main.getByRole('article')).toHaveCount(2);
    await main.getByRole('link', { name: t.clearFilters }).click();
    await expect(page).toHaveURL(`/${locale}/seller/orders`);
    const mixed = main
      .getByRole('article')
      .filter({ hasText: `${scenario.search}-mixed` });
    await expect(mixed).toContainText(t.supportDelivery);
    await expect(mixed).toContainText(
      locale === 'fa' ? 'کاسهٔ آبی' : 'Blue bowl'
    );
    await expect(mixed).toContainText(
      new Intl.NumberFormat(locale).format(80000)
    );
    await expect(main).not.toContainText('Other maker item');
    await expect(mixed.getByRole('button')).toHaveCount(0);
    await checkLayout(page, isMobile);

    const single = main
      .getByRole('article')
      .filter({ has: page.getByText(scenario.search, { exact: true }) });
    const ship = single.getByRole('button', { name: t.markShipped });
    const actions: string[] = [];
    const release = Promise.withResolvers<void>();
    await page.route(
      `**/api/seller/orders/${scenario.search}/status`,
      async route => {
        actions.push(route.request().postDataJSON().action);
        if (actions.length === 1) {
          await release.promise;
          await route.fulfill({ status: 409, json: { error: 'Raw conflict' } });
        } else if (actions.length === 2) {
          await route.abort('failed');
        } else await route.fallback();
      }
    );
    await ship.click();
    await expect(dialog).toContainText(t.confirmShipped);
    expect(actions).toEqual([]);
    await dialog
      .getByRole('button', { name: t.markShipped })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    await expect.poll(() => actions).toEqual(['mark_shipped']);
    await expect(dialog.getByRole('button', { name: t.saving })).toBeDisabled();
    release.resolve();
    await expect(main.getByRole('alert')).toContainText(t.orderChanged);
    await expect(main).not.toContainText('Raw conflict');
    await expect(single.getByText(orders.paid, { exact: true })).toBeVisible();
    expect(actions).toEqual(['mark_shipped']);

    await ship.click();
    await dialog.getByRole('button', { name: t.markShipped }).click();
    await expect(main.getByRole('alert')).toContainText(t.connectionFailed);
    await main.getByRole('button', { name: t.reload }).click();
    await expect(main.getByRole('alert')).toHaveCount(0);
    await ship.click();
    await dialog.getByRole('button', { name: t.markShipped }).click();
    await expect(main.getByText(t.savedShipped)).toBeVisible();
    await expect(
      single.getByText(orders.shipped, { exact: true })
    ).toBeVisible();
    await single.getByRole('button', { name: t.markDelivered }).click();
    await expect(dialog).toContainText(t.confirmDelivered);
    await dialog.getByRole('button', { name: t.markDelivered }).click();
    await expect(main.getByText(t.savedDelivered)).toBeVisible();
    await expect(
      single.getByText(orders.delivered, { exact: true })
    ).toBeVisible();
    expect(actions).toEqual([
      'mark_shipped',
      'mark_shipped',
      'mark_shipped',
      'mark_delivered',
    ]);
    await expect(single.getByRole('button')).toHaveCount(0);

    // A lost connection looks like a sign-out to next-auth. Keep the page.
    const wake = () =>
      page.evaluate(() =>
        document.dispatchEvent(new Event('visibilitychange'))
      );
    const shopLink = page.locator(
      `[data-site-navbar] a[href="/${locale}/seller"]`
    );
    await page.context().setOffline(true);
    await wake();
    // The header believes it; the page stays.
    await expect(shopLink).toHaveCount(0);
    await expect(single).toBeVisible();
    await page.context().setOffline(false);
    await expect(shopLink).not.toHaveCount(0);
    await expect(single).toBeVisible();

    // Signing out elsewhere must take the buyers' addresses off this screen.
    await page.context().clearCookies();
    // next-auth tells the other tabs in this way.
    await page.evaluate(() =>
      new BroadcastChannel('next-auth').postMessage({
        event: 'session',
        data: { trigger: 'signout' },
      })
    );
    await expect(page).toHaveURL(new RegExp(`/${locale}/auth/login`));
    await expect(page.getByText(scenario.search)).toHaveCount(0);
  });
}
