import {
  addToCart,
  createListing,
  expect,
  locales,
  messages,
  openPage,
  signIn,
  test,
  type Locale,
} from './support.mjs';

for (const locale of locales) {
  const t = messages[locale];

  test(`${locale} seller lists, operator publishes, buyer orders and operator fulfils`, async ({
    scenario,
  }) => {
    const seller = await scenario.newPage();
    const operator = await scenario.newPage();
    const buyer = await scenario.newPage();
    const slug =
      await test.step('Seller signs in and submits a listing with a PNG', () =>
        createListing(seller, scenario, locale));

    await test.step('Operator approves a manual review and the public listing appears', async () => {
      const path = `/${locale}/product/${slug}`;
      await buyer.goto(path);
      await expect(buyer.getByTestId('404-page')).toBeAttached();
      await expect(
        buyer.getByRole('heading', { name: scenario.title, exact: true })
      ).toHaveCount(0);
      await signIn(operator, locale, 'admin', `/${locale}/admin`);
      await operator
        .getByRole('link', { name: new RegExp(t.admin.productModeration) })
        .click();
      const listing = operator
        .getByRole('article')
        .filter({ hasText: scenario.title });
      await expect(
        listing.getByRole('img', { name: 'synthetic-bowl.png' })
      ).toBeVisible();
      await listing
        .getByRole('button', { name: t.admin.approve, exact: true })
        .click();
      await expect(listing).toHaveCount(0);
      await openPage(buyer, locale, `/product/${slug}`);
      await expect(
        buyer.getByRole('heading', { name: scenario.title, exact: true })
      ).toBeVisible();
    });

    const orderId =
      await test.step('Buyer searches the storefront and places an offline order', async () => {
        await signIn(buyer, locale, 'buyer', `/${locale}`);
        await expect(
          buyer
            .getByRole('main')
            .getByRole('heading', { name: t.home.hero.title, exact: true })
        ).toBeVisible();
        await buyer
          .getByRole('link', { name: t.home.hero.cta, exact: true })
          .click();
        await expect(
          buyer.getByRole('heading', { name: t.explore.title, exact: true })
        ).toBeVisible();
        const search = buyer
          .getByRole('main')
          .getByPlaceholder(t.explore.searchPlaceholder);
        await search.fill(scenario.search);
        await search.press('Enter');
        await expect(buyer).toHaveURL(
          url => url.searchParams.get('q') === scenario.search
        );
        await expect(
          buyer.getByRole('heading', { name: t.explore.searchResults })
        ).toBeVisible();
        await buyer
          .getByRole('main')
          .locator(`a[href="/${locale}/product/${slug}"]`)
          .click();
        await expect(
          buyer.getByRole('heading', { name: scenario.title, exact: true })
        ).toBeVisible();
        await addToCart(buyer, locale);
        await buyer
          .getByRole('link', { name: new RegExp(t.navigation.cart) })
          .click();
        await expect(
          buyer.getByRole('main').getByRole('link', { name: scenario.title })
        ).toBeVisible();
        await buyer
          .getByRole('link', { name: t.cart.proceedToCheckout })
          .click();
        await expect(
          buyer.getByRole('heading', { name: t.checkout.title, exact: true })
        ).toBeVisible();
        await expect(
          buyer.getByText('Synthetic address; not deliverable')
        ).toBeVisible();
        await buyer
          .getByRole('button', { name: t.common.next, exact: true })
          .click();
        await buyer
          .getByText(t.checkout.standardShipping, { exact: true })
          .click();
        await buyer
          .getByRole('button', { name: t.common.next, exact: true })
          .click();
        await expect(
          buyer.getByRole('heading', {
            name: t.checkout.paymentMethod,
            exact: true,
          })
        ).toBeVisible();
        await expect(
          buyer.getByRole('combobox', { name: t.checkout.paymentMethod })
        ).toHaveText(t.checkout.cashOnDelivery);
        await buyer
          .getByRole('button', { name: t.checkout.placeOrder, exact: true })
          .click();
        await expect(buyer).toHaveURL(
          url =>
            url.pathname === `/${locale}/order/failed` &&
            url.searchParams.get('reason') === 'manual'
        );
        await expect(
          buyer.getByRole('heading', { name: t.order.paymentPending })
        ).toBeVisible();
        await expect(
          buyer.getByText(t.order.offlinePaymentInstructions)
        ).toBeVisible();
        const orderId = new URL(buyer.url()).searchParams.get('orderId');
        if (!orderId)
          throw new Error('Offline order confirmation omitted its order ID.');
        await expect(buyer.getByText(orderId, { exact: true })).toBeVisible();
        const receiptPath = `/${locale}/order/${orderId}`;
        const viewOrder = buyer.getByRole('link', {
          name: t.order.viewOrder,
          exact: true,
        });
        await expect(viewOrder).toHaveAttribute('href', receiptPath);
        await viewOrder.click();
        await expect(buyer).toHaveURL(receiptPath);
        await expect(
          buyer.getByRole('heading', { name: t.order.success })
        ).toBeVisible();
        await expect(
          buyer.getByText(scenario.title, { exact: true })
        ).toBeVisible();
        return orderId;
      });

    await test.step('Operator records offline payment, ships and delivers the order', async () => {
      await openPage(operator, locale, '/admin/orders');
      const order = operator
        .getByRole('row')
        .filter({ has: operator.getByText(orderId, { exact: true }) });
      await expect(order.getByText('OFFLINE:PENDING')).toBeVisible();
      operator.once('dialog', dialog => dialog.accept());
      await order.getByRole('button', { name: t.admin.markAsPaid }).click();
      await expect(order.getByText('OFFLINE:PAID')).toBeVisible();
      await scenario.expectNotification(orderId, 'order_paid');

      await order.getByRole('link', { name: orderId, exact: true }).click();
      await expect(operator).toHaveURL(
        url =>
          url.pathname === `/${locale}/admin/shipping` &&
          url.searchParams.get('order') === orderId
      );
      const shipment = operator.locator('div.rounded-lg.border').filter({
        has: operator.getByText(orderId.slice(-8), { exact: true }),
      });
      const tracking = `SYNTHETIC-${scenario.search}`;
      for (const status of ['SHIPPED', 'DELIVERED'] as const) {
        await shipment
          .getByRole('button', { name: t.admin.editShipment, exact: true })
          .click();
        await shipment.getByLabel(t.admin.status, { exact: true }).click();
        await operator
          .getByRole('option', {
            name: t.admin.shippingStatus[status],
            exact: true,
          })
          .click();
        await shipment
          .getByLabel(t.admin.trackingNumber, { exact: true })
          .fill(tracking);
        await shipment
          .getByRole('button', { name: t.admin.save, exact: true })
          .click();
        await expect(
          shipment.getByText(t.admin.shippingStatus[status], { exact: true })
        ).toBeVisible();
        await scenario.expectNotification(
          orderId,
          `order_${status.toLowerCase()}`
        );
      }
      await openPage(buyer, locale, `/order/${orderId}`);
      await expect(
        buyer.getByText(t.order.status_delivered, { exact: true }).first()
      ).toBeVisible();
      await expect(
        buyer.getByText(tracking, { exact: true }).first()
      ).toBeVisible();
    });
  });
}

test('the language switcher changes direction and preserves the search query', async ({
  scenario,
  isMobile,
}) => {
  const page = await scenario.newPage();
  const route = '/explore?q=ceramic';
  await openPage(page, 'fa', route);
  const switchTo = async (from: Locale, to: Locale) => {
    const switcher = page.getByRole('combobox', {
      name: messages[from].common.language,
      exact: true,
    });
    if (isMobile && !(await switcher.isVisible())) {
      await page.getByRole('button', { name: 'Toggle menu' }).click();
    }
    await switcher.selectOption(to);
    await expect(page).toHaveURL(`/${to}${route}`);
    await expect(page.locator('html')).toHaveAttribute('lang', to);
    await expect(page.locator('html')).toHaveAttribute(
      'dir',
      to === 'fa' ? 'rtl' : 'ltr'
    );
  };
  await switchTo('fa', 'en');
  await switchTo('en', 'fa');
});
