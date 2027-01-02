import { browserTarget } from '../scripts/dev/browser-target.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';
import { checkLayout, checkWidths } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  openPage,
  seededBowl,
  test,
} from './support.mjs';

// Cancel only the app's SELECT waiting on this test's own lock. The page
// gets a real read failure without a test switch in the production app.
async function failSearchRead(navigate: () => Promise<void>) {
  const { env } = browserTarget();
  const db = await connectLocal(env.DATABASE_URL, 'test');
  try {
    await verifyIdentity(db, 'test');
    await db.query('BEGIN');
    try {
      await db.query(
        'LOCK TABLE "ProductAttribute" IN ACCESS EXCLUSIVE MODE NOWAIT'
      );
      await Promise.all([
        navigate(),
        expect
          .poll(async () => {
            // Refresh the activity snapshot while the lock is held.
            await db.query('SELECT pg_stat_clear_snapshot()');
            const { rows } = await db.query(`
            SELECT pg_cancel_backend(pid) AS cancelled
            FROM pg_stat_activity
            WHERE datname = current_database() AND application_name = 'kiarakraft-app'
              AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
              AND query LIKE '%"ProductAttribute"%' AND query LIKE '%"ProductTranslation"%'
          `);
            return rows[0]?.cancelled;
          })
          .toBe(true),
      ]);
    } finally {
      await db.query('ROLLBACK');
    }
  } finally {
    await db.end();
  }
}

for (const locale of locales) {
  const t = messages[locale];
  test(`${locale} native dropdowns reserve equal outer insets for text and arrow`, async ({
    page,
    isMobile,
  }) => {
    await openPage(page, locale, '/explore');
    const sort = page.locator('#explore-sort');
    const menu = page.locator('button[aria-controls="site-mobile-menu"]');
    const language = page.locator('[data-site-navbar]').getByRole('combobox');
    for (const width of isMobile ? [360, 390] : [1280]) {
      await page.setViewportSize({ width, height: 844 });
      // Enlarged browser text switches a desktop to the phone header.
      for (const size of isMobile ? [16, 32] : [16]) {
        await page.locator('html').evaluate((html, size) => {
          html.style.fontSize = size + 'px';
        }, size);
        if (
          (await menu.isVisible()) &&
          (await menu.getAttribute('aria-expanded')) === 'false'
        )
          await menu.click();
        await expect(language).toBeVisible();
        expect(
          await page
            .locator('[data-site-navbar]')
            .evaluate(nav => nav.scrollWidth <= nav.clientWidth)
        ).toBe(true);
        for (const select of [sort, language]) {
          for (const disabled of [false, true]) {
            await select.evaluate((field: HTMLSelectElement, disabled) => {
              field.disabled = disabled;
            }, disabled);
            if (!disabled) await select.focus();
            const style = await select.evaluate(field => {
              const css = getComputedStyle(field);
              return {
                direction: css.direction,
                appearance: css.appearance,
                start: parseFloat(css.paddingInlineStart),
                end: parseFloat(css.paddingInlineEnd),
                arrow: parseFloat(css.backgroundSize),
                position: css.backgroundPositionX,
                overflow: css.textOverflow,
                image: css.backgroundImage,
                fits: field.clientWidth <= field.parentElement!.clientWidth,
              };
            });
            expect(style.fits).toBe(true);
            expect(style.direction).toBe(locale === 'fa' ? 'rtl' : 'ltr');
            expect(style.appearance).toBe('none');
            expect(style.image).not.toBe('none');
            expect(style.start).toBeGreaterThan(0);
            expect(style.end).toBeGreaterThan(style.start + style.arrow);
            expect(style.overflow).toBe('ellipsis');
            expect(style.position).toContain(style.start + 'px');
            expect(/right|100%/.test(style.position)).toBe(locale === 'en');
          }
          await select.evaluate((field: HTMLSelectElement) => {
            field.disabled = false;
          });
        }
      }
    }
  });

  test(`${locale} Persian search, spelling fallback and literal input`, async ({
    page,
    isMobile,
  }) => {
    await openPage(page, locale, '/explore');
    const main = page.getByRole('main');
    const bowl = main.locator(`a[href="/${locale}/product/${seededBowl}"]`);
    const input = page.getByRole('searchbox', { name: t.navigation.search });
    async function search(query: string) {
      await input.fill(query);
      await input.press('Enter');
      await expect(page).toHaveURL(url => url.searchParams.get('q') === query);
      await expect(input).toHaveValue(query);
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(
        t.explore.searchResultsFor.replace('{query}', query)
      );
    }

    const similar = main.getByText(t.explore.similarResults, { exact: true });
    for (const query of ['کاسه نمونه', 'نمونه کاسه', 'كاسهٔ سفالي', 'bowl']) {
      await search(query);
      await expect(bowl).toBeVisible();
      await expect(similar).toHaveCount(0);
    }
    await search('کاسح');
    await expect(bowl).toBeVisible();
    await expect(similar).toBeVisible();
    await checkLayout(page, isMobile);

    await search(`%_\\ " '<b> 🏺 ${'z'.repeat(300)}`);
    await expect(
      main.getByText(t.explore.noSearchResults, { exact: true })
    ).toBeVisible();
    await expect(similar).toHaveCount(0);
    await expect(
      main.getByRole('heading', { level: 1 }).locator('b')
    ).toHaveCount(0);
    await checkWidths(page, isMobile);
  });

  test(`${locale} failed search retries with filters and Back drops unapplied prices`, async ({
    page,
    isMobile,
  }) => {
    const main = page.getByRole('main');
    const route = '/explore?q=bowl&minPrice=۵۰۰۰۰';
    await failSearchRead(() => openPage(page, locale, route));
    await expect(main.getByRole('alert')).toContainText(t.explore.loadFailed);
    await expect(main.getByText(t.explore.noSearchResults)).toHaveCount(0);
    await expect(main.getByRole('status')).toHaveCount(0);
    await checkLayout(page, isMobile);
    await main.getByRole('button', { name: t.cart.retry }).click();
    const bowl = main.locator(`a[href="/${locale}/product/${seededBowl}"]`);
    await expect(bowl).toBeVisible();
    await expect(page).toHaveURL(
      url => url.searchParams.get('minPrice') === '۵۰۰۰۰'
    );
    const price = main.getByLabel(t.explore.filters.minPrice, { exact: true });
    const showPrice = async () => {
      if (!(await price.isVisible()))
        await main
          .locator('button[aria-controls="explore-price-filters"]')
          .click();
    };
    await showPrice();
    const apply = main.getByRole('button', {
      name: t.explore.apply,
      exact: true,
    });
    // Applying the current value changes only its representation in the URL.
    await apply.click();
    await expect(page).toHaveURL(
      url => url.searchParams.get('minPrice') === '50000'
    );
    await showPrice();
    await price.fill('80000');
    await page.goBack();
    await expect(page).toHaveURL(
      url => url.searchParams.get('minPrice') === '۵۰۰۰۰'
    );
    await showPrice();
    await expect(price).toHaveValue(
      new Intl.NumberFormat(locale).format(50000)
    );
    await price.fill('200000');
    await apply.click();
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('q') === 'bowl' &&
        url.searchParams.get('minPrice') === '200000'
    );
    await expect(bowl).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(
      url => url.searchParams.get('minPrice') === '۵۰۰۰۰'
    );
    await expect(bowl).toBeVisible();
    await showPrice();
    await expect(price).toHaveValue(
      new Intl.NumberFormat(locale).format(50000)
    );
  });

  test(`${locale} Back and Forward discard draft prices even when only space encoding changes`, async ({
    page,
  }) => {
    await openPage(page, locale, '/explore?q=ceramic%20bowl&minPrice=50000');
    const main = page.getByRole('main');
    const price = main.getByLabel(t.explore.filters.minPrice, { exact: true });
    const applied = new Intl.NumberFormat(locale).format(50000);
    const checkPrice = async (space: string) => {
      await expect(page).toHaveURL(
        url => url.search === `?q=ceramic${space}bowl&minPrice=50000`
      );
      if (!(await price.isVisible())) {
        await main
          .locator('button[aria-controls="explore-price-filters"]')
          .click();
      }
      await expect(price).toHaveValue(applied);
    };
    await checkPrice('%20');
    await main
      .getByRole('button', { name: t.explore.apply, exact: true })
      .click();
    await checkPrice('+');
    await price.fill('80000');
    await page.goBack();
    await checkPrice('%20');
    await price.fill('90000');
    await page.goForward();
    await checkPrice('+');
  });
}
