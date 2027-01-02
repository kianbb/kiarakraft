import AxeBuilder from '@axe-core/playwright';
import { expect, locales, messages, openPage, test } from './support.mjs';

for (const locale of locales) {
  const t = messages[locale].shop;
  const pagination = messages[locale].explore.pagination.label;

  test(`${locale} public shop, paging and private seller fields`, async ({
    scenario,
    isMobile,
  }) => {
    const shop = await scenario.addShop(true);
    const page = await scenario.newPage();
    const route = `/shop/${shop.handle}`;
    const path = `/${locale}${route}`;
    const origin = 'https://www.kiarakraft.com';
    await openPage(page, locale, route);
    const main = page.getByRole('main');
    const header = main.locator('header');
    const products = main.getByRole('region', { name: t.products });
    const cards = products.getByRole('article');
    const productLinks = () =>
      cards
        .getByRole('heading')
        .getByRole('link')
        .evaluateAll(links => links.map(link => link.getAttribute('href')));
    const productPaths = shop.slugs.map(slug => `/${locale}/product/${slug}`);

    const heading = header.getByRole('heading', { level: 1, name: shop.name });
    await expect(heading).toBeVisible();
    if (locale === 'fa') await expect(heading).toHaveAttribute('lang', 'en');
    await expect(header.getByText(`@${shop.handle}`)).toHaveAttribute(
      'dir',
      'ltr'
    );
    await expect(header.getByText(t.verified, { exact: true })).toBeVisible();
    await expect(
      header.getByText(locale === 'fa' ? '۲۱ محصول' : '21 products', {
        exact: true,
      })
    ).toBeVisible();
    await expect(header.locator('time')).toHaveText(
      locale === 'fa' ? 'فروردین ۱۴۰۳' : 'April 2024'
    );
    await expect(header.getByText(/tehran/i)).toHaveCount(1);
    const story = header.getByText('این داستان کارگاه من است.', {
      exact: false,
    });
    await expect(story).toHaveCSS('white-space', 'pre-wrap');
    expect(await story.textContent()).toBe(shop.bio);
    if (locale === 'en') await expect(story).toHaveAttribute('lang', 'fa');
    await expect(header.getByRole('link', { name: t.website })).toHaveAttribute(
      'href',
      'https://example.invalid/studio'
    );
    await expect(header.locator('img')).toHaveCount(2);
    await expect(page).toHaveTitle(
      new RegExp(t.metadata.title.replace('{name}', shop.name))
    );
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      origin + path
    );
    for (const [language, prefix] of [
      ['fa-IR', 'fa'],
      ['en-US', 'en'],
    ]) {
      await expect(
        page.locator(`link[rel=alternate][hreflang="${language}"]`)
      ).toHaveAttribute('href', `${origin}/${prefix}${route}`);
    }
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /\/categories\/woodwork\.webp$/
    );
    const metadata = await page
      .locator('title, meta, link[rel="canonical"]')
      .evaluateAll(tags => tags.map(tag => tag.outerHTML).join(''));
    for (const value of shop.privateValues) {
      expect(metadata).not.toContain(value);
      await expect(main).not.toContainText(value);
    }
    await expect(cards).toHaveCount(20);
    expect(await productLinks()).toEqual(productPaths.slice(0, 20));
    const cover = cards
      .first()
      .getByRole('img', { name: 'Synthetic listing 21' });
    await expect(cover).not.toHaveAttribute('loading', 'lazy');
    await expect(cards.nth(4).locator('img')).toHaveAttribute(
      'loading',
      'lazy'
    );
    const rating = locale === 'fa' ? /۴٫۰.*۱/ : /4\.0.*1/;
    await expect(cards.first()).toContainText(rating);

    for (const width of isMobile ? [360, 390] : [1280]) {
      await page.setViewportSize({ width, height: 844 });
      const grid = products.locator('.grid-cols-pair');
      const expectLayout = async (columns: number) => {
        await expect
          .poll(() =>
            main.evaluate(element => element.scrollWidth <= element.clientWidth)
          )
          .toBe(true);
        expect(
          await grid.evaluate(
            element =>
              getComputedStyle(element).gridTemplateColumns.split(' ').length
          )
        ).toBe(columns);
      };
      await expectLayout(isMobile ? 2 : 4);
      const largeText = await page.addStyleTag({
        content: 'html { font-size: 32px }',
      });
      // Two cards no longer fit side by side on a phone with very large text.
      await expectLayout(isMobile ? 1 : 4);
      await largeText.evaluate(element =>
        element.parentNode?.removeChild(element)
      );
    }

    const { violations } = await new AxeBuilder({ page })
      .include('#main-content')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map(node => node.target),
      }))
    ).toEqual([]);

    for (const query of ['page=abc', 'page=2&page=1', 'page=-1', 'page=1.5']) {
      await openPage(page, locale, `${route}?${query}`);
      await expect(cards).toHaveCount(20);
      expect(await productLinks()).toEqual(productPaths.slice(0, 20));
    }
    await openPage(page, locale, `${route}?page=99999999999999999999`);
    await expect(cards).toHaveCount(1);
    expect(await productLinks()).toEqual(productPaths.slice(20));
    const pager = main.getByRole('navigation', { name: pagination });
    await expect(pager.locator('[aria-current="page"]')).toHaveText(
      new Intl.NumberFormat(locale).format(2)
    );
    await pager.locator(`a[href="${path}"]`).click();
    await expect(page).toHaveURL(url => url.pathname + url.search === path);
    await expect(cards).toHaveCount(20);

    // Request the wire responses as an anonymous visitor, including the Flight payload.
    for (const [url, headers, contentType] of [
      [path, {}, /text\/html/],
      [`${path}?_rsc=`, { RSC: '1' }, /text\/x-component/],
    ] as const) {
      const response = await page.request.get(url, { headers });
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toMatch(contentType);
      const body = await response.text();
      expect(body).toContain(shop.name);
      expect(body).toContain(shop.slugs[0]);
      for (const value of shop.privateValues) expect(body).not.toContain(value);
    }
  });

  test(`${locale} empty and missing shops`, async ({ scenario }) => {
    const shop = await scenario.addShop(false);
    const page = await scenario.newPage();
    await openPage(page, locale, `/shop/${shop.handle}`);
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 1, name: shop.name })
    ).toBeVisible();
    await expect(main.getByText(t.empty)).toBeVisible();
    await expect(
      main.getByText(locale === 'fa' ? '۰ محصول' : '0 products', {
        exact: true,
      })
    ).toBeVisible();
    await expect(main.getByRole('article')).toHaveCount(0);
    await expect(
      main.getByRole('navigation', { name: pagination })
    ).toHaveCount(0);
    await expect(main.getByText(t.verified, { exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: t.website })).toHaveCount(0);
    await expect(main.locator('header img')).toHaveCount(0);
    await expect(
      main.locator('header').getByText('S', { exact: true })
    ).toBeVisible();
    await expect(main.getByRole('link', { name: t.browse })).toHaveAttribute(
      'href',
      `/${locale}/explore`
    );

    const missingPath = `/${locale}/shop/${shop.handle}-missing`;
    await page.goto(missingPath);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(
      main.getByRole('heading', { level: 1, name: t.notFound.title })
    ).toBeVisible();
    await expect(main.getByText(t.notFound.description)).toBeVisible();
    await expect(
      page.locator('meta[name="robots"][content*="noindex"]').first()
    ).toBeAttached();
    await expect(main.getByRole('link', { name: t.browse })).toHaveAttribute(
      'href',
      `/${locale}/explore`
    );
    await expect(
      main.getByRole('link', { name: t.notFound.home })
    ).toHaveAttribute('href', `/${locale}`);
    // The page streams, so the answer carries the not-found marker, not a 404.
    const missing = await page.request.get(missingPath);
    expect(await missing.text()).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
  });
}
