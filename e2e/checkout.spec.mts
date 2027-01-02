import type { Page } from '@playwright/test';
import { checkLayout, checkWidths } from './layout.mjs';
import {
  addToCart,
  completeSignIn,
  expect,
  fillSeededCart,
  locales,
  messages,
  openPage,
  signIn,
  test,
} from './support.mjs';

const home = {
  id: 'home',
  fullName: 'Synthetic Buyer',
  line1: 'Synthetic house',
  city: 'Test city',
  province: 'Test province',
  country: 'IR',
  phone: '00000000',
  line2: null,
  postal: null,
  isDefault: true,
};
const office = {
  ...home,
  id: 'office',
  line1: 'Synthetic office',
  isDefault: false,
};

for (const locale of locales) {
  const {
    checkout: t,
    common,
    cart,
    product,
    order,
    orders: orderText,
  } = messages[locale];
  const number = new Intl.NumberFormat(locale);

  const session = '**/api/auth/session';
  const recheck = (page: Page) =>
    page.evaluate(() => {
      const channel = new BroadcastChannel('next-auth');
      channel.postMessage({ event: 'session', data: { trigger: 'signout' } });
      channel.close();
    });
  const notice = (page: Page) =>
    page
      .getByRole('alert')
      .filter({ hasText: messages[locale].auth.connectionFailed });
  async function loseSession(page: Page) {
    await page.route(session, request => request.abort('failed'));
    await recheck(page);
    await expect(notice(page)).toBeVisible();
    await page.unroute(session);
  }
  async function retrySession(page: Page) {
    await notice(page).getByRole('button', { name: cart.retry }).click();
  }

  test(`${locale} cart refreshes a changed quantity after session recovery`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    const url = `**/api/cart?locale=${locale}`;
    const [original] = await Promise.all([
      page.waitForResponse(url),
      openPage(page, locale, '/cart'),
    ]);
    const [line] = await original.json();
    const quantity = page.getByRole('spinbutton', { name: product.quantity });
    await expect(quantity).toHaveValue(number.format(1));
    await loseSession(page);
    const release = Promise.withResolvers<void>();
    await page.route(url, async route => {
      await release.promise;
      await route.fulfill({ json: [{ ...line, quantity: 2 }] });
    });
    try {
      await retrySession(page);
      await expect(quantity).toHaveValue(number.format(1));
    } finally {
      release.resolve();
    }
    await expect(quantity).toHaveValue(number.format(2));
  });

  test(`${locale} checkout can retry a failed address chunk without losing the cart`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    // Discover the hashed editor chunk in this build, then keep that script
    // alone unavailable on a fresh visit. The addresses API stays available.
    const scripts = new Set<string>();
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/_next/static/chunks/'))
        scripts.add(request.url());
    });
    await openPage(page, locale, '/checkout');
    const address = page.getByRole('radio').first();
    await expect(address).toBeChecked();
    const summary = page.getByRole('region', { name: t.orderSummary });
    const original = await summary.innerText();
    const chunks: string[] = [];
    for (const url of scripts) {
      const script = await (await page.request.get(url)).text();
      if (
        script.includes('/api/addresses') &&
        script.includes('addressLoadFailed')
      )
        chunks.push(url);
    }
    expect(chunks).toHaveLength(1);
    // The browser or the chunk loader may ask again by itself.
    let offline = true;
    let blocked = 0;
    await page.context().route(chunks[0], route => {
      if (!offline) return route.fallback();
      blocked++;
      return route.abort('failed');
    });
    await page.reload();
    const failure = page
      .getByRole('alert')
      .filter({ hasText: t.addressLoadFailed });
    await expect(failure).toBeVisible();
    expect(blocked).toBeGreaterThan(0);
    await expect(page.locator('[aria-current="step"]')).toContainText(
      t.shippingAddress
    );
    await expect(summary).toBeVisible();
    expect(await summary.innerText()).toBe(original);
    offline = false;
    await failure.getByRole('button', { name: cart.retry }).click();
    await expect(address).toBeChecked();
    await expect(failure).toHaveCount(0);
    await expect(page.locator('[aria-current="step"]')).toContainText(
      t.shippingAddress
    );
    expect(await summary.innerText()).toBe(original);
    await page.getByRole('button', { name: common.next, exact: true }).click();
    await expect(page.locator('[aria-current="step"]')).toContainText(
      t.shippingMethod
    );
  });

  test(`${locale} reconnect preserves a saved address choice and a new draft through a failed address read`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    let reads = 0;
    let fail = false;
    await page.route('**/api/addresses', route => {
      reads++;
      return fail
        ? route.abort('failed')
        : route.fulfill({ json: [home, office] });
    });
    await openPage(page, locale, '/checkout');
    const selected = page.getByRole('radio', { name: /Synthetic office/ });
    await selected.check();
    await loseSession(page);
    await retrySession(page);
    await expect(selected).toBeVisible();
    await expect(selected).toBeChecked();
    await page.getByRole('button', { name: t.addAddress, exact: true }).click();
    const field = page.getByLabel(t.addressLine1, { exact: true });
    await field.fill('Draft house');
    expect(reads).toBe(1);
    fail = true;
    await loseSession(page);
    await retrySession(page);
    await expect(field).toBeVisible();
    await expect(field).toBeEditable();
    await expect(field).toHaveValue('Draft house');
    expect(reads).toBe(1);
  });

  test(`${locale} checkout detects silent sign-out on focus after session recovery`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    await openPage(page, locale, '/checkout');
    const field = page.getByRole('radio').first();
    await expect(field).toBeChecked();
    await loseSession(page);
    await retrySession(page);
    await expect(field).toBeVisible();
    const menu = page.locator('#site-user-menu');
    await expect(menu).toBeAttached();
    // No sign-out broadcast. The provider alone skips this revisit.
    await page.context().clearCookies();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page).toHaveURL(
      url => url.pathname === `/${locale}/auth/login`
    );
    await expect(field).toHaveCount(0);
    await expect(menu).toHaveCount(0);
  });

  for (const route of ['cart', 'checkout']) {
    test(`${locale} ${route} keeps the draft offline and returns after confirmed sign-out`, async ({
      scenario,
    }) => {
      const page = await scenario.newPage();
      await fillSeededCart(page, scenario, locale);
      await page.route('**/api/addresses', request =>
        request.fulfill({ json: [] })
      );
      await openPage(page, locale, '/' + route);
      const field =
        route === 'checkout'
          ? page.getByLabel(t.addressLine1, { exact: true })
          : page.getByRole('spinbutton', { name: product.quantity });
      if (route === 'checkout') await field.fill(home.line1);
      const value = route === 'checkout' ? home.line1 : number.format(1);
      await expect(field).toHaveValue(value);

      await loseSession(page);
      await expect(page).toHaveURL(`/${locale}/${route}`);
      await expect(field).toBeHidden();
      await retrySession(page);
      await expect(field).toBeVisible();
      await expect(field).toHaveValue(value);

      if (route === 'checkout') {
        // A new session must never inherit the previous buyer's draft.
        await page.route(session, request =>
          request.fulfill({ json: { user: { id: 'second-buyer' } } })
        );
        await recheck(page);
        await expect(field).toHaveValue('');
        await page.unroute(session);
      }
      await page.context().clearCookies();
      await recheck(page);
      await completeSignIn(page, locale, `/${locale}/${route}`);
      await expect(field).toHaveValue(route === 'checkout' ? '' : value);
    });
  }

  test(`${locale} failed cart edits roll back to the last confirmed quantity`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    const cartUrl = `**/api/cart?locale=${locale}`;
    await page.route(
      cartUrl,
      route => route.fulfill({ status: 500, json: {} }),
      { times: 1 }
    );
    await openPage(page, locale, '/cart');
    await expect(
      page.getByRole('alert').filter({ hasText: cart.loadFailed })
    ).toBeFocused();
    await page.getByRole('button', { name: cart.retry }).click();
    const quantity = page.getByRole('spinbutton', { name: product.quantity });
    const checkout = page.getByRole('link', { name: cart.proceedToCheckout });
    await expect(quantity).toHaveValue(number.format(1));
    const release = Promise.withResolvers<void>();
    const requests: number[] = [];
    await page.route('**/api/cart/*', async route => {
      requests.push(route.request().postDataJSON().quantity);
      if (requests.length === 1) {
        await release.promise;
        await route.fallback();
      } else {
        await route.fulfill({ status: 400, json: { error: 'Raw cart error' } });
      }
    });
    const increase = page.getByRole('button', {
      name: product.increaseQuantity,
    });
    await increase.click();
    await expect.poll(() => requests).toEqual([2]);
    await quantity.fill('٣');
    await expect(checkout).toHaveCount(0);
    await expect(quantity).toHaveValue(number.format(3));
    release.resolve();
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: cart.updateFailed })
    ).toBeVisible();
    await expect(quantity).toHaveValue(number.format(2));
    await expect(checkout).toBeVisible();
    expect(requests).toEqual([2, 3]);
    await expect(page.getByText('Raw cart error')).toHaveCount(0);
    const subtotal = page.getByRole('main').locator('dd').first();
    const confirmed = await subtotal.innerText();
    const [response] = await Promise.all([
      page.waitForResponse(cartUrl),
      openPage(page, locale, '/cart'),
    ]);
    await expect(quantity).toHaveValue(number.format(2));
    await expect(subtotal).toHaveText(confirmed);
    const longTitle =
      locale === 'fa' ? 'کاسهٔ دست‌ساز' : 'Handmade ceramic bowl';
    const [line] = await response.json();
    line.product.title = longTitle.repeat(8);
    line.product.priceToman = 1234567890;
    await page.route(cartUrl, route => route.fulfill({ json: [line] }));
    await openPage(page, locale, '/cart');
    await expect(
      page.getByRole('link', { name: longTitle.repeat(8) })
    ).toBeVisible();
    await checkWidths(page, isMobile);
  });

  test(`${locale} cart refresh picks up another tab's change without undoing local edits`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    await openPage(page, locale, '/cart');
    const quantity = page.getByRole('spinbutton', { name: product.quantity });
    await expect(quantity).toHaveValue(number.format(1));

    const other = await page.context().newPage();
    await openPage(other, locale, '/cart');
    const [saved] = await Promise.all([
      other.waitForResponse('**/api/cart/*'),
      other.getByRole('spinbutton', { name: product.quantity }).fill('2'),
    ]);
    expect(saved.status()).toBe(200);
    const stale = await saved.json();
    await other.close();
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(quantity).toHaveValue(number.format(2));

    const url = `**/api/cart?locale=${locale}`;
    const release = Promise.withResolvers<void>();
    // Keep this rule in place. Removing it (`times: 1`) while the next read
    // starts can make Playwright handle that read twice.
    let held = false;
    await page.route(url, async route => {
      if (held) return route.fallback();
      held = true;
      await release.promise;
      await route.fulfill({ json: [stale] });
    });
    try {
      await Promise.all([
        page.waitForRequest(url),
        page.evaluate(() =>
          document.dispatchEvent(new Event('visibilitychange'))
        ),
      ]);
      await expect(quantity).toHaveValue(number.format(2));
      const [local] = await Promise.all([
        page.waitForResponse('**/api/cart/*'),
        quantity.fill('3'),
      ]);
      expect(local.status()).toBe(200);
      await expect(
        page.getByRole('link', { name: cart.proceedToCheckout })
      ).toBeVisible();
      // Discard the stale response and fetch the post-edit cart.
      const nextRead = page.waitForRequest(url);
      release.resolve();
      const fresh = await (await nextRead).response();
      expect(fresh?.status()).toBe(200);
      expect((await fresh!.json())[0].quantity).toBe(3);
      await expect(quantity).toHaveValue(number.format(3));
    } finally {
      release.resolve();
    }
  });

  test(`${locale} keyboard selection, deletion and delivery use the remaining address`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    const freshHome = { ...home, line1: 'Synthetic house updated elsewhere' };
    let addresses = [home, office];
    await page.route('**/api/addresses', route =>
      route.fulfill({ json: addresses })
    );
    await page.route('**/api/addresses/office', route => {
      addresses = [freshHome];
      return route.fulfill({ json: {} });
    });
    await openPage(page, locale, '/checkout');
    const first = page.getByRole('radio', { name: /Synthetic house/ });
    const second = page.getByRole('radio', { name: /Synthetic office/ });
    const next = page.getByRole('button', { name: common.next, exact: true });
    await expect(first).toBeChecked();
    await expect(page.getByText(t.notChosen)).toBeVisible();
    await expect(page.getByText(t.total, { exact: true })).toHaveCount(0);
    await checkWidths(page, isMobile);
    await first.press('ArrowDown');
    await expect(second).toBeChecked();
    await second.press('Tab');
    await page.keyboard.press('Tab');
    const remove = page.getByRole('button', {
      name: new RegExp(t.deleteAddress + '.*Synthetic office'),
    });
    await expect(remove).toBeFocused();
    await remove.press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('button', { name: t.deleteAddress, exact: true })
      .press('Enter');
    await expect(second).toHaveCount(0);
    await expect(first).toBeChecked();
    await expect(first).toBeFocused();
    await expect(
      page.getByText(freshHome.line1, { exact: true })
    ).toBeVisible();
    await next.press('Enter');
    const heading = page.getByRole('heading', {
      name: t.shippingMethod,
      exact: true,
    });
    await expect(heading).toBeFocused();
    await checkWidths(page, isMobile);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('radio', { name: new RegExp(t.expressShipping) })
    ).toBeChecked();
    await next.press('Enter');
    await expect(
      page.getByRole('heading', { name: t.paymentReview })
    ).toBeFocused();
    await expect(
      page.getByText(freshHome.line1, { exact: true })
    ).toBeVisible();
    await expect(page.getByText(office.line1)).toHaveCount(0);
    await expect(
      page.getByText(t.expressShipping, { exact: true })
    ).toBeVisible();
    await checkWidths(page, isMobile);
  });

  test(`${locale} a first address keeps its values through an error and submits Latin phone and postal digits`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    const submitted = { ...home, phone: '+09 12', postal: '012' };
    let saved: typeof submitted | undefined;
    const attempts: unknown[] = [];
    await page.route('**/api/addresses', route => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: saved ? [saved] : [] });
      attempts.push(route.request().postDataJSON());
      if (attempts.length > 1) saved = submitted;
      return attempts.length === 1
        ? route.fulfill({
            status: 500,
            json: { error: 'Internal server error' },
          })
        : route.fulfill({ status: 201, json: submitted });
    });
    await openPage(page, locale, '/checkout');
    for (const [label, value] of [
      [t.fullName, home.fullName],
      [t.phone, '+۰۹ ١٢'],
      [t.addressLine1, home.line1],
      [t.city, home.city],
      [t.province, home.province],
      [t.postalCode, '۰١۲'],
    ]) {
      await page.getByLabel(label, { exact: true }).fill(value);
    }
    const submit = page.getByRole('button', {
      name: t.addAddress,
      exact: true,
    });
    await submit.click();
    await expect(
      page.getByRole('alert').filter({ hasText: t.addressSaveFailed })
    ).toBeFocused();
    await expect(page.getByLabel(t.phone, { exact: true })).toHaveValue(
      '+۰۹ ١٢'
    );
    await submit.click();
    await expect(page.getByRole('radio')).toBeChecked();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toMatchObject({ phone: '+09 12', postal: '012' });
    await expect(
      page.getByText(locale === 'fa' ? '+۰۹ ۱۲' : '+09 12', { exact: true })
    ).toBeVisible();
    await expect(
      page.getByText(locale === 'fa' ? '۰۱۲' : '012', { exact: true })
    ).toBeVisible();

    await page.route('**/api/addresses/home', route => {
      const update = { ...home, ...route.request().postDataJSON() };
      saved = { ...update, city: 'Fresh city' };
      return route.fulfill({ json: update });
    });
    await page.getByRole('button', { name: new RegExp(t.editAddress) }).click();
    await page
      .getByLabel(t.addressLine1, { exact: true })
      .fill('Synthetic updated house');
    await page
      .getByRole('button', { name: t.updateAddress, exact: true })
      .click();
    await expect(
      page.getByRole('radio', { name: /Synthetic updated house.*Fresh city/ })
    ).toBeChecked();
  });

  test(`${locale} changing only the default on an address stored with Persian digits`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await fillSeededCart(page, scenario, locale);
    const address = { ...office, phone: '۰۹۱۲۳۴۵۶۷۸۹', postal: '۰۱۲۳۴۵۶۷۸۹' };
    await page.route('**/api/addresses', route =>
      route.fulfill({ json: [address] })
    );
    await page.route('**/api/addresses/office', route =>
      route.fulfill({ json: { ...address, isDefault: true } })
    );
    await openPage(page, locale, '/checkout');
    await page.getByRole('button', { name: new RegExp(t.editAddress) }).click();
    await page.getByLabel(t.setAsDefault).check();
    const [request] = await Promise.all([
      page.waitForRequest('**/api/addresses/office'),
      page.getByRole('button', { name: t.updateAddress, exact: true }).click(),
    ]);
    expect(request.method()).toBe('PUT');
    expect(request.postDataJSON()).toEqual({ isDefault: true });
  });

  test(`${locale} a changed price requires a fresh review before placing exactly one order`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    const slug = await scenario.addBowlListing(4);
    await signIn(page, locale, 'buyer', `/${locale}/product/${slug}`);
    await addToCart(page, locale);
    await openPage(page, locale, '/checkout');
    const next = page.getByRole('button', { name: common.next, exact: true });
    await next.click();
    const formatAmount = (amount: number) =>
      `${number.format(amount)} ${common.currency}`;
    const deliveryCost = 120000;
    const express = page.locator('label').filter({
      has: page.getByText(t.expressShipping, { exact: true }),
    });
    const deliveryPrice = await express
      .getByText(formatAmount(deliveryCost), { exact: true })
      .innerText();
    await express.getByText(t.expressShipping, { exact: true }).click();
    await next.click();
    await expect(
      page.getByRole('radio', { name: t.bankTransfer, exact: true })
    ).toBeChecked();
    await expect(page.getByText(t.transferHint)).toBeVisible();
    await expect(
      page.getByRole('radio', { name: t.onlineSoon, exact: true })
    ).toBeDisabled();
    await expect(page.getByRole('radio')).toHaveCount(2);
    const summary = page.getByRole('region', { name: t.orderSummary });
    const total = summary.locator('dd').last();
    await expect(total).toHaveText(formatAmount(100000 + deliveryCost));
    await scenario.changeBowlPrice(135000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const statuses: number[] = [];
    page.on('response', response => {
      if (
        new URL(response.url()).pathname === '/api/orders' &&
        response.request().method() === 'POST'
      )
        statuses.push(response.status());
    });
    await page
      .getByRole('button', { name: t.placeOrder, exact: true })
      .dblclick();
    const changed = page.getByRole('alert').filter({ hasText: t.cartChanged });
    await expect(changed).toBeFocused();
    await expect(changed).toContainText(scenario.title);
    await expect(total).toHaveText(formatAmount(135000 + deliveryCost));
    const confirm = page.getByRole('button', {
      name: t.confirmRevisedOrder,
      exact: true,
    });
    await expect(confirm).toBeDisabled();
    expect(statuses).toEqual([409]);
    expect(await scenario.bowlOrderTotals()).toEqual([]);
    await page.getByRole('checkbox', { name: t.acknowledgeRevision }).check();
    await confirm.click();
    await expect(page).toHaveURL(
      url =>
        url.pathname === `/${locale}/order/placed` &&
        !url.searchParams.has('reason')
    );
    expect(statuses).toEqual([409, 200]);
    expect(await scenario.bowlOrderTotals()).toEqual([135000 + deliveryCost]);

    const orderId = new URL(page.url()).searchParams.get('orderId');
    if (!orderId)
      throw new Error('The order result must include its order number.');
    const receiptPath = `/${locale}/account/orders/${orderId}`;
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { name: order.success })
    ).toBeVisible();
    await expect(main.getByText(order.paymentPendingManual)).toBeVisible();
    await expect(
      main.getByText(order.offlinePaymentInstructions)
    ).toBeVisible();
    const transfer = main.getByRole('region', { name: order.transferHeading });
    await expect(transfer).toContainText(formatAmount(135000 + deliveryCost));
    await expect(transfer).toContainText('نمونه / Sample account');
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
    for (const [name, expected] of [
      [order.copyCard, '0000000000000018'],
      [order.copyIban, 'IR220000000000000000000001'],
    ]) {
      await transfer.getByRole('button', { name }).click();
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(expected);
    }
    await expect(main.getByText(orderId, { exact: true })).toHaveAttribute(
      'dir',
      'ltr'
    );
    await expect(
      main.getByRole('link', { name: order.continueShopping })
    ).toHaveAttribute('href', `/${locale}/explore`);
    const viewOrder = main.getByRole('link', {
      name: order.viewOrder,
      exact: true,
    });
    await expect(viewOrder).toHaveAttribute('href', receiptPath);
    await checkLayout(page, isMobile);
    await openPage(
      page,
      locale,
      `/order/failed?reason=manual&orderId=${orderId}`
    );
    await expect(page).toHaveURL(`/${locale}/order/placed?orderId=${orderId}`);
    await expect(
      main.getByRole('heading', { name: order.success })
    ).toBeVisible();
    await expect(viewOrder).toHaveAttribute('href', receiptPath);
    await viewOrder.click();
    await expect(page).toHaveURL(receiptPath);
    await expect(transfer).toContainText('نمونه / Sample account');
    const receiptSummary = main.getByRole('region', {
      name: orderText.paymentSummary,
    });
    await expect(receiptSummary.locator('dd')).toHaveText([
      formatAmount(135000),
      deliveryPrice,
      formatAmount(135000 + deliveryCost),
      orderText.pending,
    ]);
    const delivery = main.getByRole('region', { name: orderText.shippingInfo });
    await expect(
      delivery.getByText(t.expressShipping, { exact: true })
    ).toBeVisible();
    await expect(
      delivery.getByText(deliveryPrice, { exact: true })
    ).toBeVisible();
    const items = main.getByRole('region', { name: orderText.orderItems });
    await expect(items.locator('dd')).toHaveText([
      number.format(1),
      formatAmount(135000),
      formatAmount(135000),
    ]);
    await checkLayout(page, isMobile);

    await scenario.changeBowlPrice(145000);
    const oldPath = `/${locale}/order/${orderId}`;
    const redirected = await page.goto(oldPath);
    await expect(page).toHaveURL(receiptPath);
    const redirectSource = redirected?.request().redirectedFrom();
    expect(redirectSource && new URL(redirectSource.url()).pathname).toBe(
      oldPath
    );
    await expect(
      main.getByRole('heading', { name: orderText.orderDetails })
    ).toBeVisible();
    await expect(items.locator('dd')).toHaveText([
      number.format(1),
      formatAmount(135000),
      formatAmount(135000),
    ]);

    await openPage(
      page,
      locale,
      `/order/failed?reason=verification_failed&orderId=${orderId}`
    );
    await expect(
      main.getByRole('heading', { name: order.paymentFailed })
    ).toBeVisible();
    await expect(main.getByText(order.paymentVerificationFailed)).toBeVisible();
    await expect(viewOrder).toHaveAttribute('href', receiptPath);
    await expect(
      main.locator(`a[href="/${locale}/checkout"], a[href="/${locale}/cart"]`)
    ).toHaveCount(0);
    await checkLayout(page, isMobile);
    await viewOrder.click();
    await expect(page).toHaveURL(receiptPath);
    await expect(
      receiptSummary.getByText(orderText.pending, { exact: true })
    ).toBeVisible();

    await openPage(page, locale, '/order/failed?reason=payment_not_found');
    await expect(
      main.getByRole('link', { name: order.backToCart })
    ).toHaveAttribute('href', `/${locale}/cart`);
    await expect(viewOrder).toHaveCount(0);

    await openPage(page, locale, '/account/orders');
    await expect(
      main.getByRole('link', { name: new RegExp(orderId) })
    ).toHaveAttribute('href', receiptPath);
    await checkLayout(page, isMobile);
    expect(await scenario.bowlOrderTotals()).toEqual([135000 + deliveryCost]);
  });

  for (const change of [
    'addressChanged',
    'deliveryPriceChanged',
    'addressGone',
  ] as const) {
    test(`${locale} ${change} keeps the lines and requires a fresh acknowledgement`, async ({
      scenario,
    }) => {
      const page = await scenario.newPage();
      await fillSeededCart(page, scenario, locale);
      let addresses = [home];
      await page.route('**/api/addresses', route =>
        route.fulfill({ json: addresses })
      );
      const [response] = await Promise.all([
        page.waitForResponse(`**/api/cart?locale=${locale}`),
        openPage(page, locale, '/checkout'),
      ]);
      const cartLines = await response.json();
      expect(cartLines).toHaveLength(1);
      const [line] = cartLines;
      const lines = [
        {
          id: line.id,
          quantity: line.quantity,
          unitPriceToman: line.product.priceToman,
        },
      ];
      const subtotal = line.quantity * line.product.priceToman;
      const { isDefault, ...address } = home;
      const updated =
        change === 'addressGone'
          ? { ...address, id: office.id, line1: office.line1 }
          : change === 'addressChanged'
            ? { ...address, line1: 'New destination' }
            : address;
      const fee = change === 'deliveryPriceChanged' ? 75000 : 50000;
      const requests: unknown[] = [];
      await page.route('**/api/orders?*', route => {
        requests.push(route.request().postDataJSON());
        if (requests.length > 1)
          return route.fulfill({ status: 500, json: {} });
        addresses = [{ ...updated, isDefault }];
        return route.fulfill({
          status: 409,
          json: {
            itemIds: [],
            revisedCart: change === 'deliveryPriceChanged' ? null : cartLines,
            ...(change === 'deliveryPriceChanged'
              ? { shippingPriceToman: fee }
              : { revisedAddress: change === 'addressGone' ? null : updated }),
          },
        });
      });
      const next = page.getByRole('button', { name: common.next, exact: true });
      await next.click();
      await page.getByText(t.standardShipping, { exact: true }).click();
      await next.click();
      const totals = page
        .getByRole('region', { name: t.orderSummary })
        .locator('dd');
      await expect(totals.last()).toHaveText(
        `${number.format(subtotal + 50000)} ${common.currency}`
      );
      await page
        .getByRole('button', { name: t.placeOrder, exact: true })
        .click();
      await expect(
        page.getByRole('alert').filter({ hasText: t[change] })
      ).toBeFocused();
      if (change === 'addressGone') {
        await expect(
          page.getByRole('radio', { name: /Synthetic office/ })
        ).toBeChecked();
        await next.click();
        await next.click();
      }
      await expect(
        page.getByText(updated.line1, { exact: true })
      ).toBeVisible();
      await expect(totals.nth(1)).toHaveText(
        `${number.format(fee)} ${common.currency}`
      );
      await expect(totals.last()).toHaveText(
        `${number.format(subtotal + fee)} ${common.currency}`
      );
      const confirm = page.getByRole('button', {
        name: t.confirmRevisedOrder,
        exact: true,
      });
      await expect(confirm).toBeDisabled();
      expect(requests).toEqual([
        {
          reviewed: {
            address,
            lines,
            shippingMethod: 'STANDARD',
            shippingPriceToman: 50000,
          },
        },
      ]);
      await page.getByRole('checkbox', { name: t.acknowledgeRevision }).check();
      await confirm.click();
      await expect(
        page.getByRole('alert').filter({ hasText: t.orderFailed })
      ).toBeVisible();
      expect(requests).toHaveLength(2);
      expect(requests[1]).toEqual({
        reviewed: {
          address: updated,
          lines,
          shippingMethod: 'STANDARD',
          shippingPriceToman: fee,
        },
      });
    });
  }

  test(`${locale} payment setup failure opens the created order exactly once`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    const slug = await scenario.addBowlListing(4);
    await signIn(page, locale, 'buyer', `/${locale}/product/${slug}`);
    await addToCart(page, locale);
    const orders: unknown[] = [];
    const payments: unknown[] = [];
    const release = Promise.withResolvers<void>();
    await page.route('**/api/orders?*', route => {
      orders.push(route.request().postDataJSON());
      return route.fallback();
    });
    await page.route('**/api/payments/create?*', async route => {
      payments.push(route.request().postDataJSON());
      await release.promise;
      await route.fulfill({
        status: 500,
        json: { error: 'Raw payment failure' },
      });
    });
    await openPage(page, locale, '/checkout');
    const next = page.getByRole('button', { name: common.next, exact: true });
    await next.click();
    await page.getByText(t.standardShipping, { exact: true }).click();
    await next.click();
    const submit = page.getByRole('button', {
      name: t.placeOrder,
      exact: true,
    });
    await expect(
      page.getByRole('radio', { name: t.bankTransfer, exact: true })
    ).toBeChecked();
    const [created] = await Promise.all([
      page.waitForResponse(
        response =>
          new URL(response.url()).pathname === '/api/orders' &&
          response.request().method() === 'POST'
      ),
      submit.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      }),
    ]);
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    expect(typeof id).toBe('string');
    await expect
      .poll(() => payments)
      .toEqual([{ orderId: id, paymentMethod: 'bank_transfer' }]);
    // The committed order emptied the cart. Recovery must retain the lock
    // while the payment response is outstanding.
    try {
      await loseSession(page);
      const [refreshed] = await Promise.all([
        page.waitForResponse(`**/api/cart?locale=${locale}`),
        retrySession(page),
      ]);
      expect(await refreshed.json()).toEqual([]);
      await expect(page.getByText(t.cartUpdatedElsewhere)).toBeVisible();
      await expect(
        page.getByRole('button', { name: t.placing, exact: true })
      ).toBeDisabled();
    } finally {
      release.resolve();
    }
    await expect(page).toHaveURL(`/${locale}/account/orders/${id}`);
    await expect(page.getByText(id, { exact: true })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: orderText.paymentSummary })
        .getByText(orderText.noPaymentRecord)
    ).toBeVisible();
    await expect(page.getByText('Raw payment failure')).toHaveCount(0);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toEqual({
      reviewed: {
        lines: [
          {
            id: expect.any(String),
            quantity: 1,
            unitPriceToman: expect.any(Number),
          },
        ],
        address: expect.objectContaining({ id: expect.any(String) }),
        shippingMethod: 'STANDARD',
        shippingPriceToman: 50000,
      },
    });
  });
}
