import { checkLayout } from './layout.mjs';
import { expect, locales, messages, openPage, test } from './support.mjs';

for (const locale of locales) {
  const t = messages[locale];

  test(`${locale} information pages and footer destinations`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    const routes = [
      'about',
      'contact',
      'help',
      'legal/terms',
      'legal/privacy',
      'legal/refunds',
      'legal/shipping',
    ];
    for (const route of routes) {
      await openPage(page, locale, '/' + route);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('main')).not.toContainText('[Missing:');
      await checkLayout(page, isMobile);
      if (route === 'about') {
        const urls = await page
          .locator('footer a')
          .evaluateAll(links => links.map(link => link.getAttribute('href')));
        for (const destination of routes)
          expect(urls).toContain(`/${locale}/${destination}`);
        for (const href of urls) {
          expect(href).toMatch(new RegExp('^/' + locale + '(/|$)'));
          const response = await page.request.get(href!, { maxRedirects: 0 });
          expect(response.status(), href!).toBe(200);
          await response.dispose();
        }
      }
      if (route.startsWith('legal/')) {
        const links = page
          .getByRole('navigation', { name: t.info.contents })
          .getByRole('link');
        expect(await links.count()).toBeGreaterThan(0);
        for (const link of await links.all()) {
          const hash = await link.getAttribute('href');
          expect(hash).toMatch(/^#[a-zA-Z]+$/);
          await link.click();
          await expect(page.locator(hash!)).toBeInViewport();
          expect(new URL(page.url()).hash).toBe(hash);
        }
      }
    }
  });

  test(`${locale} unknown URLs have the localized 404 shell`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    for (const path of [
      `/${locale}/nothing-here`,
      `/${locale}/legal/nothing`,
      `/${locale}/seller/nothing`,
      ...(locale === 'fa' ? ['/nothing-here'] : []),
    ]) {
      expect((await page.goto(path))?.status(), path).toBe(404);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        locale === 'fa' ? 'rtl' : 'ltr'
      );
      await expect(
        page.locator('meta[name=robots][content*=noindex]').first()
      ).toBeAttached();
      await expect(page.locator('[data-site-navbar]')).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
      await expect(page.locator('h1')).toHaveText(t.info.missing);
      for (const suffix of ['', '/explore'])
        await expect(
          page.locator(`main a[href="/${locale}${suffix}"]`)
        ).toBeVisible();
    }
    await checkLayout(page, isMobile);
    for (const section of [
      'seller/products/new',
      'seller/profile',
      'seller/orders',
      'admin/orders',
    ]) {
      await page.goto(`/${locale}/${section}`);
      expect(new URL(page.url()).pathname).toBe(`/${locale}/auth/login`);
    }
  });

  test(`${locale} contact keeps typed text and sends once per attempt`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    const message = 'سؤال دربارهٔ "رنگ" < ۵\nhttps://example.invalid/?a=b&c=d';
    const payload = { name: 'Sam', email: 'buyer@example.invalid', message };
    let requests = 0;
    await page.route('**/api/contact', async route => {
      expect(route.request().postDataJSON()).toEqual(payload);
      requests++;
      if (requests === 1) return route.abort('internetdisconnected');
      if (requests === 2)
        return route.fulfill({ status: 429, json: { error: 'RATE_LIMITED' } });
      if (requests === 3)
        return route.fulfill({
          status: 500,
          json: { error: 'private error text' },
        });
      return route.fulfill({ json: { ok: true } });
    });
    await openPage(page, locale, '/contact');
    const main = page.locator('main');
    const submit = main.locator('button[type=submit]');
    await submit.click();
    await expect(main.locator('#name')).toBeFocused();
    await expect(main.locator('#message-error')).toHaveText(
      t.contact.invalidMessage
    );
    await checkLayout(page, isMobile);
    expect(requests).toBe(0);
    for (const [key, value] of Object.entries(payload))
      await main.locator('#' + key).fill(value);
    for (const error of [
      t.contact.noAnswer,
      t.auth.tooManyAttempts,
      t.contact.errorMessage,
    ]) {
      await submit.click();
      await expect(main.getByRole('alert')).toHaveText(error);
      for (const [key, value] of Object.entries(payload))
        await expect(main.locator('#' + key)).toHaveValue(value);
    }
    await submit.click();
    await expect(main.getByRole('status')).toHaveText(t.contact.successMessage);
    await expect(main.locator('#message')).toHaveValue('');
    expect(requests).toBe(4);
  });

  test(`${locale} offline shell retries from a direct visit`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    expect((await page.goto(`/${locale}/offline`))?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('h1')).toHaveCount(1);
    await checkLayout(page, isMobile);
    await page.getByRole('button', { name: t.info.retry }).click();
    await expect(page).toHaveURL(new RegExp('/' + locale + '$'));
  });
}
