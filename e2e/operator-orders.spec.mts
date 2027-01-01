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
