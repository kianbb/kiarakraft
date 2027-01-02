import type { Page } from '@playwright/test';
import { checkLayout } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  openPage,
  signIn,
  test,
} from './support.mjs';

async function waitForRefresh(page: Page) {
  const path = new URL(page.url()).pathname;
  const response = await page.waitForResponse(
    response =>
      new URL(response.url()).pathname === path &&
      response.request().headers().rsc === '1'
  );
  await response.finished();
}

for (const locale of locales) {
  const { returns, reviews, orders, afterPurchase, wishlist, cart } =
    messages[locale];
  for (const switchAccount of [false, true]) {
    test(`${locale} orders ${switchAccount ? 'render the next account after a failed session read' : 'detect silent expiry on revisiting after recovery'}`, async ({
      scenario,
    }) => {
      await scenario.addBowlListing(5);
      await scenario.addPurchase();
      const page = await scenario.newPage();
      const path = `/${locale}/account/orders`;
      await signIn(page, locale, 'buyer', path);
      await openPage(page, locale, '/account/orders');
      // next-auth reads the session twice on loading. A late good answer
      // would undo the failure simulated below.
      await page.waitForLoadState('networkidle');
      const order = page.locator(`a[href="${path}/${scenario.search}"]`);
      const menu = page.locator('#site-user-menu');
      await expect(order).toBeVisible();
      await expect(menu).toBeAttached();
      const session = '**/api/auth/session';
      let reads = 0;
      await page.route(session, route => {
        reads++;
        return route.fallback();
      });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      let failures = 0;
      await page.route(session, route => {
        failures++;
        return route.abort('failed');
      });
      const revisit = () =>
        page.evaluate(() =>
          document.dispatchEvent(new Event('visibilitychange'))
        );
      await revisit();
      await expect.poll(() => failures).toBeGreaterThanOrEqual(2);
      expect(reads).toBe(0);
      await expect(menu).toHaveCount(0);
      await expect(order).toBeVisible();
      if (switchAccount) {
        // Keep this tab offline through the sign-in broadcasts. Only our
        // confirmation read will see the new account before router.refresh.
        const other = await page.context().newPage();
        await signIn(other, locale, 'seller', `/${locale}/seller`);
        await other.close();
        await page.bringToFront();
      }
      await page.unroute(session);
      if (switchAccount) {
        // The new server tree must render even if the provider is still
        // offline. Allow only the independent confirmation request.
        await page.route(session, route =>
          route.request().headers()['content-type']
            ? route.abort('failed')
            : route.fallback()
        );
      }
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      if (switchAccount) {
        await expect(
          page.getByRole('heading', { name: orders.noOrders })
        ).toBeVisible();
        await expect(order).toHaveCount(0);
        await expect(page).toHaveURL(path);
      } else {
        await expect(menu).toBeAttached();
        await expect(order).toBeVisible();
        await page.context().clearCookies();
        await revisit();
        await expect(page).toHaveURL(
          url => url.pathname === `/${locale}/auth/login`
        );
        await expect(order).toHaveCount(0);
        await expect(menu).toHaveCount(0);
      }
    });
  }

  const literal = `It's "blue" / <b>handmade</b> & glazed`;
  test(`${locale} return receipt after a lost answer and keyboard review`, async ({
    scenario,
    isMobile,
  }) => {
    await scenario.addBowlListing(5);
    await scenario.addPurchase();
    const page = await scenario.newPage();
    const main = page.getByRole('main');
    const order = `/account/orders/${scenario.search}`;
    await signIn(page, locale, 'buyer', `/${locale}${order}`);
    // Inspect the authenticated HTML before any client code can enable submit.
    for (const action of ['return', 'review']) {
      const response = await page.request.get(`/${locale}${order}/${action}`);
      const html = await response.text();
      expect(html).toMatch(/<form[^>]*method="post"/i);
      expect(html).toMatch(
        /<button(?=[^>]*type="submit")(?=[^>]*disabled)[^>]*>/
      );
    }
    await main.getByRole('link', { name: orders.requestReturn }).click();
    await expect(main.getByRole('radio')).toBeChecked();
    await checkLayout(page, isMobile);
    const reason = main.getByLabel(returns.reasonForReturn);
    const submit = main.getByRole('button', { name: returns.submitRequest });
    await reason.fill('   short   ');
    await submit.click();
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await expect(reason).toHaveValue('   short   ');
    await expect(reason).toBeFocused();

    let stored = false;
    await page.route('**/api/returns', async route => {
      const result = await route.fetch();
      stored = result.status() === 201;
      await route.abort('failed');
    });
    await reason.fill(literal);
    await Promise.all([waitForRefresh(page), submit.click()]);
    await expect(main.getByRole('status')).toContainText(
      orders.returnRequested
    );
    expect(stored).toBe(true);
    await expect(main.getByText(literal, { exact: true })).toBeVisible();
    await expect(main.getByRole('status')).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(`/${locale}${order}`);
    await expect(
      main.getByText(orders.returnRequested, { exact: true })
    ).toBeVisible();
    await expect(
      main.getByRole('link', { name: orders.requestReturn })
    ).toHaveCount(0);
    await main.getByRole('link', { name: orders.leaveReview }).click();
    const stars = main.getByRole('radio');
    await expect(stars).toHaveCount(5);
    await expect(main.getByText(reviews.reviewInfo)).toBeVisible();
    await checkLayout(page, isMobile);
    await main.getByRole('link', { name: afterPurchase.backToOrder }).focus();
    await page.keyboard.press('Tab');
    await expect(stars.first()).toBeFocused();
    await page.keyboard.press('Space');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    await expect(stars.nth(3)).toBeChecked();
    await expect(stars.nth(3)).toHaveAccessibleName(
      locale === 'fa' ? '۴ از ۵، خوب' : '4 out of 5, Good'
    );
    await page.keyboard.press('Tab');
    await page.keyboard.insertText(literal);
    await page.keyboard.press('Tab');
    await page.keyboard.insertText("It's <b>lovely</b>!");
    await page.keyboard.press('Tab');
    const send = main.getByRole('button', { name: reviews.submitReview });
    await expect(send).toBeFocused();
    // Lose both the acknowledgement and the recovery read. The retry
    // conflicts and must recover the saved review without losing the draft.
    await page.route(
      '**/api/reviews',
      async route => {
        const result = await route.fetch();
        expect(result.status()).toBe(201);
        await route.abort('failed');
      },
      { times: 1 }
    );
    await page.route('**/api/reviews/check?*', route => route.abort('failed'), {
      times: 1,
    });
    await page.keyboard.press('Enter');
    await expect(main.getByRole('alert')).toContainText(afterPurchase.unknown);
    await expect(main.getByLabel(reviews.reviewTitle)).toHaveValue(literal);
    await expect(main.getByLabel(reviews.reviewBody)).toHaveValue(
      "It's <b>lovely</b>!"
    );
    await expect(stars.nth(3)).toBeChecked();
    await main
      .getByLabel(reviews.reviewBody)
      .fill('Changed after losing the answer');
    await send.press('Enter');
    await expect(main.getByText(reviews.allReviewed)).toBeVisible();
    await expect(main.getByRole('alert')).toContainText(reviews.different);
    await expect(main.getByRole('alert')).toContainText(
      'Changed after losing the answer'
    );
    await expect(main.getByRole('status')).toContainText("It's <b>lovely</b>!");
    await expect(main.getByRole('status')).toBeFocused();
    await expect(main.getByText(reviews.waiting)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(`/${locale}${order}`);
    await expect(
      main.getByText(orders.returnRequested, { exact: true })
    ).toBeVisible();
    await expect(
      main.getByRole('link', { name: orders.leaveReview })
    ).toHaveCount(0);
    await openPage(page, locale, order + '/return');
    await expect(main.getByText(literal, { exact: true })).toBeVisible();
    await expect(main.getByRole('radio')).toHaveCount(0);
    await openPage(page, locale, order + '/review');
    await expect(main.getByText(reviews.waiting)).toBeVisible();
    await expect(main.getByText(literal, { exact: true })).toBeVisible();
    await expect(
      main.getByText("It's <b>lovely</b>!", { exact: true })
    ).toBeVisible();
    await expect(main.locator('b')).toHaveCount(0);
    await expect(stars).toHaveCount(0);
  });

  test(`${locale} return errors stay with each item and a review keeps the other draft`, async ({
    scenario,
  }) => {
    await scenario.addBowlListing(5);
    await scenario.addPurchase(2);
    const page = await scenario.newPage();
    const main = page.getByRole('main');
    const order = `/account/orders/${scenario.search}`;
    await signIn(page, locale, 'buyer', `/${locale}${order}/return`);
    const items = main.getByRole('radio');
    const reason = main.getByLabel(returns.reasonForReturn);
    const submit = main.getByRole('button', { name: returns.submitRequest });
    const alert = main.getByRole('alert');
    await expect(items).toHaveCount(2);
    await expect(submit).toBeEnabled();
    await reason.fill(literal);
    const first = await items.first().getAttribute('value');
    await page.route('**/api/returns', route =>
      route.request().postDataJSON().orderItemId === first
        ? route.abort('failed')
        : route.fulfill({ status: 400, json: { code: 'expired' } })
    );
    await submit.click();
    await expect(alert).toContainText(afterPurchase.unknown);
    await items.last().check();
    await expect(alert).toHaveCount(0);
    await expect(reason).toHaveValue(literal);
    await submit.click();
    await expect(alert).toContainText(returns.expired);
    await items.first().check();
    await expect(alert).toContainText(afterPurchase.unknown);
    await expect(reason).toHaveValue(literal);
    await items.last().check();
    await expect(alert).toContainText(returns.expired);

    await openPage(page, locale, order + '/review');
    const sections = main.getByRole('region');
    await expect(sections).toHaveCount(2);
    const firstReview = sections.first();
    const second = sections.last();
    await second.getByLabel(reviews.reviewTitle).fill('Unsent');
    await second.getByLabel(reviews.reviewBody).fill(literal);
    await second.getByRole('radio').nth(2).check();
    await firstReview.getByRole('radio').nth(4).check();
    await Promise.all([
      waitForRefresh(page),
      firstReview.getByRole('button', { name: reviews.submitReview }).click(),
    ]);
    await expect(firstReview.getByRole('status')).toBeFocused();
    await expect(firstReview.getByText(reviews.waiting)).toBeVisible();
    await expect(second.getByLabel(reviews.reviewTitle)).toHaveValue('Unsent');
    await expect(second.getByLabel(reviews.reviewBody)).toHaveValue(literal);
    await expect(second.getByRole('radio').nth(2)).toBeChecked();
  });

  test(`${locale} wishlist count and unavailable item removal with retry`, async ({
    scenario,
    isMobile,
  }) => {
    await scenario.addBowlListing(5);
    await scenario.addPurchase();
    const page = await scenario.newPage();
    const main = page.getByRole('main');
    await signIn(page, locale, 'buyer', `/${locale}/account/wishlist`);
    const unavailable = main
      .getByRole('article')
      .filter({ hasText: cart.unavailable });
    await expect(unavailable).toBeVisible();
    await expect(main.getByRole('heading', { level: 2 })).toContainText(
      new Intl.NumberFormat(locale).format(
        await main.getByRole('article').count()
      )
    );
    await checkLayout(page, isMobile);
    const remove = unavailable.getByRole('button', {
      name: wishlist.remove,
      exact: true,
    });
    await page.route(
      '**/account/wishlist',
      route =>
        route.request().method() === 'POST'
          ? route.abort('failed')
          : route.fallback(),
      { times: 1 }
    );
    await remove.click();
    await expect(unavailable.getByRole('alert')).toContainText(
      wishlist.removeFailed
    );
    await remove.click();
    await expect(unavailable).toHaveCount(0);
    await openPage(page, locale, '/account/wishlist');
    await expect(unavailable).toHaveCount(0);
    await expect(
      main.getByRole('article').filter({ hasText: scenario.title })
    ).toBeVisible();
  });
}
