import type { Locator, Page } from '@playwright/test';
import { checkLayout } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  openPage,
  seededBowl,
  signIn,
  test,
  type Locale,
} from './support.mjs';

function dashboard(page: Page, locale: Locale) {
  const t = messages[locale].admin;
  const main = page.getByRole('main');
  const home = main
    .getByRole('navigation', { name: t.menu })
    .getByRole('link', { name: t.home, exact: true });
  return async (label: string, decision: () => Promise<void>) => {
    const line = main.getByRole('link').filter({ hasText: label });
    const count = line.locator('strong');
    const number = new Intl.NumberFormat(locale);
    await expect(count).toBeVisible();
    const before = Number(
      (await count.innerText())
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[,٬]/g, '')
    );
    expect(before).toBeGreaterThan(0);
    await line.press('Enter');
    await decision();
    await home.press('Enter');
    await expect(count).toHaveText(number.format(before - 1));
  };
}

for (const locale of locales) {
  const t = messages[locale].admin;
  const orders = messages[locale].operatorOrders;
  const root = '/' + locale + '/admin';
  test(
    locale + ' • operator follows transfer and dispatch counts',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      await scenario.addTransfer(await scenario.addBowlListing(2));
      await scenario.addNewerSoldOutBowls();
      await signIn(page, locale, 'admin', root);
      const navigation = messages[locale].navigation;
      const nav = page.locator('[data-site-navbar]');
      const toggle = nav.getByRole('button', { name: navigation.toggleMenu });
      if (isMobile) await toggle.click();
      const start = nav.getByRole('link', {
        name: navigation.operatorDashboard,
      });
      await expect(start).toBeVisible();
      await expect(start).toHaveAttribute('href', root);
      await expect(
        nav.getByRole('link', { name: navigation.sellOnKiaraKraft })
      ).toHaveCount(0);
      if (isMobile) await toggle.click();
      const main = page.getByRole('main');
      const follow = dashboard(page, locale);
      const order = main.locator(
        'a[href="' + root + '/orders/' + scenario.search + '"]'
      );
      async function confirm(label: string) {
        await main
          .getByRole('button', { name: label, exact: true })
          .press('Enter');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: orders.accept })
          .press('Enter');
        await expect(main.getByText(orders.saved)).toBeVisible();
      }
      await follow(t.transfers, async () => {
        await order.click();
        await main.getByLabel(orders.amount).fill('100000');
        await main.getByLabel(orders.reference).fill('Synthetic transfer');
        await confirm(orders.confirm);
      });
      // Confirmation invalidates both selections. The sold-out listings
      // are newer than both available products and fill all four slots.
      const visitor = await scenario.newPage();
      await openPage(visitor, locale);
      const featured = visitor.getByRole('region', {
        name: messages[locale].home.featured.products,
      });
      const paths = (region: Locator) =>
        region
          .getByRole('article')
          .getByRole('heading')
          .getByRole('link')
          .evaluateAll(links => links.map(link => link.getAttribute('href')));
      const product = `/${locale}/product/`;
      const soldOut = (n: number) => product + scenario.search + '-out-' + n;
      expect(await paths(featured)).toEqual([
        product + scenario.search,
        product + seededBowl,
        soldOut(4),
        soldOut(3),
      ]);
      await openPage(visitor, locale, `/product/${scenario.search}`);
      const related = visitor.getByRole('region', {
        name: messages[locale].product.relatedProducts,
      });
      expect(await paths(related)).toEqual([
        product + seededBowl,
        soldOut(4),
        soldOut(3),
        soldOut(2),
      ]);
      await follow(t.dispatch, async () => {
        await order.click();
        await main.getByRole('combobox').selectOption('PICKUP');
        await confirm(orders.send);
      });
    }
  );

  test(
    locale + ' • decisions, private maker switching and lost response',
    async ({ scenario, isMobile }) => {
      const text = "A buyer's <b>literal</b> words";
      await scenario.addBowlListing(1);
      await scenario.addPurchase();
      await scenario.addOperatorWork(text);
      const page = await scenario.newPage();
      const main = page.getByRole('main');
      const follow = dashboard(page, locale);
      await signIn(page, locale, 'admin', root);
      await expect(
        main.getByRole('heading', { name: t.dashboard })
      ).toBeVisible();
      await checkLayout(page, isMobile);
      await follow(t.makers, async () => {
        const first = scenario.search + '-one';
        const second = scenario.search + '-two';
        const held = Promise.withResolvers<void>();
        const started = Promise.withResolvers<void>();
        await page.route(
          '**/api/admin/sellers/' + first + '/documents',
          async route => {
            const response = await route.fetch();
            started.resolve();
            await held.promise;
            await route.fulfill({ response }).catch(() => {
              /* previous request aborted */
            });
          }
        );
        const open = (id: string) =>
          main.getByRole('link').filter({ hasText: id }).press('Enter');
        await expect(main.getByLabel(t.searchSellers)).toBeVisible();
        await checkLayout(page, isMobile);
        await open(first);
        await started.promise;
        const note = main.getByLabel(t.makerMessage);
        await note.fill('Only for the first maker');
        await main.getByRole('link', { name: t.backToMakers }).press('Enter');
        await open(second);
        await expect(note).toHaveValue('');
        const documents = main.locator('a[download]');
        await expect(documents).toHaveCount(1);
        held.resolve();
        await expect(documents).toHaveAttribute(
          'href',
          new RegExp('/' + second + '/documents/')
        );
        await expect(main.getByRole('heading', { name: second })).toBeVisible();
        await checkLayout(page, isMobile);
        const reject = main.getByRole('button', {
          name: t.reject,
          exact: true,
        });
        await reject.press('Enter');
        await expect(main.getByRole('alert')).toContainText(t.noteRequired);
        await note.fill(text);
        let writes = 0;
        await page.route(
          '**/api/admin/sellers/verify',
          async route => {
            writes++;
            expect((await route.fetch()).ok()).toBe(true);
            await route.abort('failed');
          },
          { times: 1 }
        );
        await page.route(
          '**/api/admin/work?**',
          route => route.fulfill({ status: 503 }),
          { times: 1 }
        );
        const approve = main.getByRole('button', {
          name: t.verify,
          exact: true,
        });
        await approve.press('Enter');
        await expect(main.getByRole('alert')).toContainText(t.loadFailed);
        await expect(main.getByText(t.empty)).toHaveCount(0);
        await expect(note).toHaveValue(text);
        await expect(note).toBeDisabled();
        await expect(approve).toBeDisabled();
        await main.getByRole('button', { name: t.retry }).press('Enter');
        await expect(main.getByRole('alert')).toContainText(t.changed);
        await expect(approve).toHaveCount(0);
        await expect(
          main.getByRole('article').getByText(text, { exact: true })
        ).toBeVisible();
        expect(writes).toBe(1);
      });
      await follow(t.makers, async () => {
        const first = scenario.search + '-one';
        const shop = main.getByRole('link').filter({ hasText: first });
        await shop.click();
        const note = main.getByLabel(t.makerMessage);
        const reject = main.getByRole('button', {
          name: t.reject,
          exact: true,
        });
        await expect(reject).toBeEnabled();
        await note.fill(text);

        // The first read can predate a transaction that did commit.
        const earlier = await page.request.get(
          '/api/admin/work?queue=sellers&id=' + first
        );
        expect(earlier.ok()).toBe(true);
        await page.route(
          '**/api/admin/sellers/verify',
          async route => {
            expect((await route.fetch()).ok()).toBe(true);
            await route.abort('failed');
          },
          { times: 1 }
        );
        const release = Promise.withResolvers<void>();
        let reads = 0;
        await page.route(
          '**/api/admin/work?**',
          async route => {
            if (++reads <= 3) return route.fulfill({ response: earlier });
            await release.promise;
            await route.continue();
          },
          { times: 4 }
        );
        const reload = Promise.withResolvers<void>();
        await page.route(
          '**/api/admin/sellers/' + first + '/documents',
          async route => {
            await reload.promise;
            await route.continue();
          },
          { times: 1 }
        );
        await reject.click();
        await expect.poll(() => reads, { timeout: 12000 }).toBe(4);
        await expect(note).toBeDisabled();
        await expect(reject).toBeDisabled();
        release.resolve();
        await expect(main.getByRole('alert')).toContainText(t.changed);
        const approve = main.getByRole('button', {
          name: t.verify,
          exact: true,
        });
        await expect(reject).toHaveCount(0);
        await expect(approve).toBeDisabled();
        await expect(main.locator('a[download]')).toHaveCount(0);
        reload.resolve();
        await expect(approve).toBeEnabled();
        await expect(
          main
            .getByRole('article')
            .getByText(t.makerStatus.REFUSED, { exact: true })
        ).toBeVisible();
        await expect(note).toHaveValue('');
        await main.getByRole('link', { name: t.backToMakers }).click();
        await expect(main.getByLabel(t.searchSellers)).toBeVisible();
        await expect(shop).toHaveCount(0);
        await main.locator('a[href$="sellers?status=REFUSED"]').click();
        await expect(shop).toBeVisible();
      });
      await follow(t.products, async () => {
        const rows = main
          .getByRole('article')
          .filter({ hasText: scenario.title });
        const first = rows.filter({ hasNotText: 'Second submission' });
        const second = rows.filter({ hasText: 'Second submission' });
        await expect(first).toBeVisible();
        await checkLayout(page, isMobile);
        const note = first.getByLabel(t.moderationReason);
        await note.fill(text);
        await scenario.reviseOperatorProduct();
        await second
          .getByRole('button', { name: t.approve, exact: true })
          .press('Enter');
        await expect(main.getByText(t.saved, { exact: true })).toBeVisible();
        await expect(second).toHaveCount(0);
        await expect(first).toContainText('Revised by maker');
        await expect(first).toContainText(t.draftChanged);
        await expect(note).toHaveValue('');
        await first.getByRole('button', { name: t.reuse }).click();
        await expect(note).toHaveValue(text);
        await scenario.reviseOperatorProduct();
        const reject = first.getByRole('button', {
          name: t.reject,
          exact: true,
        });
        await reject.click();
        await expect(main.getByRole('alert')).toContainText(
          t.moderationChanged
        );
        await expect(note).toHaveValue('');
        await reject.click();
        await expect(first.getByRole('alert')).toContainText(
          t.moderationInvalid
        );
        await expect(first.getByText(text, { exact: true })).toBeVisible();
        await first.getByRole('button', { name: t.discard }).click();
        await expect(first.getByText(text, { exact: true })).toHaveCount(0);
      });
      await follow(t.feedback, async () => {
        const row = main.getByRole('article').filter({ hasText: text });
        await expect(row.getByText(text, { exact: true })).toHaveCount(2);
        await checkLayout(page, isMobile);
        await row
          .getByRole('button', { name: t.unpublish, exact: true })
          .press('Enter');
        await expect(main.getByText(t.saved, { exact: true })).toBeVisible();
        await expect(row).toHaveCount(0);
        await main.locator('a[href$="reviews?status=REJECTED"]').click();
        const publish = row.getByRole('button', {
          name: t.publish,
          exact: true,
        });
        await expect(publish).toBeVisible();
        const visitor = await scenario.newPage();
        const product = `/product/${scenario.search}`;
        await openPage(visitor, locale, product);
        const reviews = visitor.getByRole('region', {
          name: messages[locale].product.reviews,
        });
        await expect(reviews).toContainText('Synthetic approved review');
        await expect(reviews).not.toContainText(text);
        await publish.click();
        await expect(main.getByText(t.saved, { exact: true })).toBeVisible();
        await expect(row).toHaveCount(0);
        await openPage(visitor, locale, product);
        await expect(reviews).toContainText(text);
        await main.locator('a[href$="reviews?status=APPROVED"]').click();
        await row
          .getByRole('button', { name: t.unpublish, exact: true })
          .click();
        await expect(row).toHaveCount(0);
        await openPage(visitor, locale, product);
        await expect(reviews).toContainText('Synthetic approved review');
        await expect(reviews).not.toContainText(text);
      });
      await follow(t.requests, async () => {
        const row = main.getByRole('article').filter({ hasText: text });
        await expect(row.locator('a')).toHaveAttribute(
          'href',
          root + '/orders/' + scenario.search
        );
        await checkLayout(page, isMobile);
        await row.getByRole('button', { name: t.acceptReturn }).press('Enter');
        await expect(main.getByText(t.saved, { exact: true })).toBeVisible();
        await main.locator('a[href$="returns?status=APPROVED"]').click();
        await row.getByRole('button', { name: t.markReceived }).press('Enter');
        await expect(main.getByRole('status')).toContainText(t.outside);
        await main.locator('a[href$="returns?status=RECEIVED"]').click();
        await expect(row.getByText(t.outside)).toBeVisible();
        await expect(row.getByRole('button')).toHaveCount(0);
      });
    }
  );
}
