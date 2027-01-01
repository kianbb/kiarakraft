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
  const { returns, reviews, orders, afterPurchase, wishlist, cart } =
    messages[locale];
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
    await submit.click();
    await expect(main.getByRole('status')).toContainText(
      orders.returnRequested
    );
    expect(stored).toBe(true);
    await expect(main.getByText(literal, { exact: true })).toBeVisible();
    await page.reload();
    await expect(main.getByText(literal, { exact: true })).toBeVisible();
    await expect(main.getByRole('radio')).toHaveCount(0);
    await main.getByRole('link', { name: afterPurchase.backToOrder }).click();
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
    await send.press('Enter');
    await expect(main.getByText(reviews.waiting)).toBeVisible();
    await openPage(page, locale, order + '/review');
    await expect(main.getByText(reviews.waiting)).toBeVisible();
    await expect(main.getByText(literal, { exact: true })).toBeVisible();
    await expect(
      main.getByText("It's <b>lovely</b>!", { exact: true })
    ).toBeVisible();
    await expect(main.locator('b')).toHaveCount(0);
    await expect(stars).toHaveCount(0);
    await openPage(page, locale, order);
    await expect(
      main.getByRole('link', { name: orders.leaveReview })
    ).toHaveCount(0);
  });

  test(`${locale} wishlist read failure, recovery and removal`, async ({
    scenario,
    isMobile,
  }) => {
    await scenario.addBowlListing(5);
    await scenario.addPurchase();
    await scenario.setWishlistReadFailure(true);
    const page = await scenario.newPage();
    const main = page.getByRole('main');
    await signIn(page, locale, 'buyer', `/${locale}/account/wishlist`);
    await expect(main.getByRole('alert')).toContainText(wishlist.loadFailed);
    await expect(main.getByText(wishlist.empty.title)).toHaveCount(0);
    await scenario.setWishlistReadFailure(false);
    await main.getByRole('button', { name: cart.retry }).click();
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
      name: cart.remove,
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
