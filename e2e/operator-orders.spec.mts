import { checkLayout, checkWidths } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  openPage,
  signIn,
  test,
} from './support.mjs';

for (const locale of locales) {
  const t = messages[locale].operatorOrders;
  test(`${locale} operator reconciles a lost confirmation and cancels a paid order`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    await scenario.addTransfer(await scenario.addBowlListing(2));
    const id = scenario.search;
    const number =
      locale === 'fa' ? id.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : id;
    const main = page.getByRole('main');
    const dialog = page.getByRole('dialog');
    const path = `/${locale}/admin/orders`;
    await signIn(page, locale, 'admin', path);
    await openPage(page, locale, '/admin/payments');
    await expect(page).toHaveURL(path + '?status=PENDING');
    await expect(main.locator(`a[href="${path}/${id}"]`)).toContainText(
      number.slice(-8)
    );
    await checkLayout(page, isMobile);
    await openPage(page, locale, '/admin/shipping');
    await expect(page).toHaveURL(path + '?status=PAID');
    await openPage(page, locale, '/admin/shipping?order=' + id);
    await expect(page).toHaveURL(path + '/' + id);
    await expect(main.getByText(t.noShipment)).toBeVisible();
    await checkLayout(page, isMobile);
    const amount = main.getByLabel(t.amount);
    const reference = main.getByLabel(t.reference);
    const confirm = main.getByRole('button', { name: t.confirm, exact: true });
    const accept = dialog.getByRole('button', { name: t.accept });
    await amount.fill('۹۹٬۹۹۹');
    await reference.fill('Bank record 246');
    await confirm.press('Enter');
    await expect(dialog.getByRole('button', { name: t.back })).toBeFocused();
    await checkWidths(page, isMobile, '[role=dialog]');
    await page.keyboard.press('Escape');
    await expect(confirm).toBeFocused();
    await confirm.press('Enter');
    await accept.press('Enter');
    await expect(main.getByRole('alert')).toContainText(t.mismatch);
    await expect(amount).toHaveValue('۹۹٬۹۹۹');
    await expect(reference).toHaveValue('Bank record 246');

    await amount.fill('۱۰۰٬۰۰۰');
    let writes = 0;
    await page.route('**/api/admin/payments/mark-paid', async route => {
      writes++;
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      return route.abort('failed');
    });
    await page.route(
      `**/api/admin/orders/${id}?*`,
      route => route.fulfill({ status: 503 }),
      { times: 1 }
    );
    await confirm.click();
    await accept.click();
    await expect(main.getByRole('alert')).toContainText(t.loadFailed);
    await expect(main.getByText(t.empty)).toHaveCount(0);
    await expect(reference).toHaveValue('Bank record 246');
    await expect(confirm).toBeDisabled();
    await main.getByRole('button', { name: t.retry }).click();
    await expect(main.getByText(t.changed)).toBeVisible();
    await expect(main.getByRole('button', { name: t.send })).toBeVisible();
    expect(writes).toBe(1);
    await checkLayout(page, isMobile);
    const stale = await page.context().newPage();
    await openPage(stale, locale, '/admin/orders/' + id);
    await stale.getByLabel(t.trackingOptional).fill('Manual tracking');
    await stale.getByLabel(t.notes).fill('Keep this operator note');
    await main.getByRole('button', { name: t.cancel, exact: true }).click();
    await expect(dialog).toContainText(t.moneyHeld);
    await expect(dialog).not.toContainText(t.email);
    await accept.click();
    await expect(main.getByText(t.moneyHeld)).toBeVisible();
    await stale.getByRole('button', { name: t.cancel, exact: true }).click();
    await stale
      .getByRole('dialog')
      .getByRole('button', { name: t.accept })
      .click();
    await expect(stale.getByRole('main').getByRole('alert')).toContainText(
      t.changed
    );
    await expect(stale.getByRole('main').getByText(t.moneyHeld)).toBeVisible();
    await stale.getByText(t.previousInput).click();
    await expect(stale.getByText('Keep this operator note')).toBeVisible();
    await stale.close();
    await openPage(
      page,
      locale,
      `/admin/orders?status=CANCELED&q=${id.slice(-8)}&page=99`
    );
    await expect(main.locator(`a[href="${path}/${id}"]`)).toContainText(
      t.moneyHeld
    );
    await expect(page).toHaveURL(url => !url.searchParams.has('page'));
    await checkLayout(page, isMobile);
  });
}

for (const locale of locales) {
  const t = messages[locale].operatorOrders;

  test(`${locale} unavailable stock leaves the transfer for manual follow-up`, async ({
    scenario,
  }) => {
    await scenario.addTransfer(await scenario.addBowlListing(0));
    const page = await scenario.newPage();
    await signIn(
      page,
      locale,
      'admin',
      `/${locale}/admin/orders/${scenario.search}`
    );
    const main = page.getByRole('main');
    const amount = main.getByLabel(t.amount);
    const reference = main.getByLabel(t.reference);
    await amount.fill('۱۰۰٬۰۰۰');
    await reference.fill('Manual record');
    await main.getByRole('button', { name: t.confirm, exact: true }).click();
    const accept = page
      .getByRole('dialog')
      .getByRole('button', { name: t.accept });
    await accept.click();
    await expect(main.getByRole('alert')).toContainText(t.stockUnavailable);
    await expect(amount).toHaveValue('۱۰۰٬۰۰۰');
    await expect(reference).toHaveValue('Manual record');
    await main.getByRole('button', { name: t.cancel, exact: true }).click();
    await accept.click();
    await expect(main.getByText(t.cancelled, { exact: true })).toBeVisible();
    await expect(main.getByText(t.moneyHeld)).toHaveCount(0);
  });

  for (const kind of ['sent', 'broken'] as const) {
    test(`${locale} legacy shipment • ${kind}`, async ({ scenario }) => {
      await scenario.addTransfer(await scenario.addBowlListing(1), kind);
      const page = await scenario.newPage();
      await signIn(
        page,
        locale,
        'admin',
        `/${locale}/admin/orders/${scenario.search}`
      );
      const main = page.getByRole('main');
      await expect(
        main.getByText(kind === 'sent' ? t.recordFirst : t.repair)
      ).toBeVisible();
      await expect(
        main.getByRole('button', { name: t.deliver, exact: true })
      ).toHaveCount(0);
      if (kind === 'broken') {
        await expect(main.getByRole('button')).toHaveCount(0);
      } else {
        await main.getByRole('combobox').selectOption('STANDARD');
        await main.getByRole('button', { name: t.sync }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).not.toContainText(t.email);
        await dialog.getByRole('button', { name: t.accept }).click();
        await expect(
          main.getByRole('button', { name: t.deliver, exact: true })
        ).toBeVisible();
      }
    });
  }

  test(`${locale} timeouts, pickup, tracking focus and returned search`, async ({
    scenario,
  }) => {
    await scenario.addTransfer(await scenario.addBowlListing(2));
    const page = await scenario.newPage();
    const path = `/${locale}/admin/orders`;
    const id = scenario.search;
    await signIn(page, locale, 'admin', path + '/' + id);
    const main = page.getByRole('main');
    const dialog = page.getByRole('dialog');
    const accept = dialog.getByRole('button', { name: t.accept });
    const button = (name: string) =>
      main.getByRole('button', { name, exact: true });
    const amount = main.getByLabel(t.amount);
    const reference = main.getByLabel(t.reference);
    await amount.fill('100000');
    await reference.fill('Bank transfer');
    // Expire just the requested deadline, without waiting for a real timeout.
    const expire = (deadline: number) =>
      page.evaluate(ms => {
        const timeout = AbortSignal.timeout;
        AbortSignal.timeout = delay => {
          if (delay !== ms) return timeout.call(AbortSignal, delay);
          AbortSignal.timeout = timeout;
          return AbortSignal.abort(new DOMException('Expired', 'TimeoutError'));
        };
      }, deadline);
    await button(t.confirm).click();
    await expire(20_000);
    await accept.click();
    await expect(main.getByText(t.unchanged)).toBeVisible();
    await expect(reference).toHaveValue('Bank transfer');
    await button(t.confirm).click();
    await expire(10_000);
    await accept.click();
    await expect(main.getByText(t.loadFailed)).toBeVisible();
    await expect(reference).toBeDisabled();
    await expect(amount).toBeDisabled();
    await button(t.retry).click();
    await main.getByRole('combobox').selectOption('PICKUP');
    await button(t.send).click();
    await expect(dialog).not.toContainText(t.email);
    await expect(dialog).toContainText(messages[locale].seller.confirmPickup);
    await accept.click();
    const code = id + 'A۱۲٣Z';
    await main.getByLabel(t.newTracking).fill(code);
    await button(t.tracking).click();
    await expect(
      main.getByText(id + 'A123Z', { exact: true }).first()
    ).toBeVisible();
    await expect(
      main.getByRole('status').filter({ hasText: t.saved })
    ).toBeFocused();
    await button(t.return).click();
    await accept.click();
    await expect(main.getByText(t.returned, { exact: true })).toBeVisible();
    await openPage(
      page,
      locale,
      '/admin/orders?status=SHIPPED&q=' + encodeURIComponent(code)
    );
    await expect(main.getByText(t.otherTabs, { exact: false })).toBeVisible();
    await main.getByRole('link', { name: t.allResults }).click();
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('status') === 'ALL' &&
        url.searchParams.get('q') === code
    );
    await main
      .getByRole('navigation', { name: t.filter })
      .getByRole('link', { name: new RegExp(t.tabs.RETURNED) })
      .click();
    await expect(page).toHaveURL(
      url => url.searchParams.get('status') === 'RETURNED'
    );
    await expect(main.locator(`a[href="${path}/${id}"]`)).toContainText(
      t.returned
    );
  });
}
