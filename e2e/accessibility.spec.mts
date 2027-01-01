import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  fillSeededCart,
  locales,
  messages,
  openPage,
  seededBowl,
  test,
} from './support.mjs';

for (const locale of locales) {
  const t = messages[locale];
  const pages = [
    { name: 'home', route: '', heading: t.home.hero.heading },
    { name: 'explore', route: '/explore', heading: t.explore.title },
    {
      name: 'product',
      route: `/product/${seededBowl}`,
      heading: locale === 'fa' ? 'کاسه سفالی نمونه' : 'Synthetic Ceramic Bowl',
    },
    { name: 'cart', route: '/cart', heading: t.cart.title },
    { name: 'checkout', route: '/checkout', heading: t.checkout.title },
    { name: 'login', route: '/auth/login', heading: t.auth.login },
  ] as const;

  for (const { name, route, heading } of pages) {
    test(`${locale} ${name} has no serious or critical axe violations`, async ({
      scenario,
    }) => {
      const page = await scenario.newPage();
      if (name === 'cart' || name === 'checkout') {
        await fillSeededCart(page, scenario, locale);
      }
      await openPage(page, locale, route);
      await expect(
        page
          .getByRole('main')
          .getByRole('heading', { name: heading, exact: true })
      ).toBeVisible();
      if (name === 'cart' || name === 'checkout') {
        await expect(
          page
            .getByRole('navigation')
            .getByRole('link', { name: new RegExp(t.navigation.cart) })
            .getByText(locale === 'fa' ? '۱' : '1', { exact: true })
        ).toBeVisible();
      }
      if (name === 'product') {
        // Loading enables this button and fades its colour. Let that start first.
        await expect(
          page
            .getByRole('main')
            .getByRole('button', { name: t.product.addToCart })
            .first()
        ).toBeEnabled();
      }
      if (name === 'cart') {
        await expect(
          page.getByRole('spinbutton', { name: t.product.quantity })
        ).toBeEnabled();
        await expect(
          page.getByRole('link', { name: t.cart.proceedToCheckout })
        ).toBeVisible();
      }
      if (name === 'checkout') {
        await expect(
          page.getByText('Synthetic address; not deliverable')
        ).toBeVisible();
      }
      const scan = async (state: string) => {
        // A colour measured halfway through a fade is not the page's colour.
        await page.evaluate(() =>
          Promise.allSettled(
            document
              .getAnimations()
              .filter(animation => animation instanceof CSSTransition)
              .map(transition => transition.finished)
          )
        );
        const { violations } = await new AxeBuilder({ page }).analyze();
        const blocking = violations.filter(
          rule => rule.impact === 'serious' || rule.impact === 'critical'
        );
        const format = (rules: typeof violations) =>
          rules.map(rule => ({
            rule: rule.id,
            impact: rule.impact,
            targets: rule.nodes.map(node => ({
              target: node.target,
              summary: node.failureSummary,
            })),
          }));
        console.log(
          `axe ${locale} ${state}: ${blocking.length} serious/critical, ${violations.length} total`
        );
        expect(format(blocking), state).toEqual([]);
      };
      await scan(name);
      if (name === 'checkout') {
        await page
          .getByRole('button', { name: t.common.next, exact: true })
          .click();
        await expect(
          page.getByText(t.checkout.standardShipping, { exact: true })
        ).toBeVisible();
        await scan('checkout shipping');
        await page
          .getByText(t.checkout.standardShipping, { exact: true })
          .click();
        await page
          .getByRole('button', { name: t.common.next, exact: true })
          .click();
        await expect(
          page.getByRole('heading', {
            name: t.checkout.paymentMethod,
            exact: true,
          })
        ).toBeVisible();
        await scan('checkout payment');
      }
    });
  }
}

for (const locale of locales) {
  test(`${locale} keyboard focus is never left behind the header`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await page.setViewportSize({ width: 844, height: 320 });
    await openPage(page, locale, '');
    const nav = page.locator('[data-site-navbar]');
    const toggle = nav.getByRole('button', {
      name: messages[locale].navigation.toggleMenu,
    });

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await nav.getByRole('combobox').focus();
    await page.keyboard.press('Tab');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const gap = () =>
      page.evaluate(() => {
        const header = document.querySelector('[data-site-navbar]')!;
        const focused = document.activeElement!;
        return header.contains(focused)
          ? Number.NEGATIVE_INFINITY
          : focused.getBoundingClientRect().top -
              header.getBoundingClientRect().bottom;
      });
    await expect.poll(gap).toBeGreaterThanOrEqual(0);

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator('.skip-link').focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelector('#main-content')!.getBoundingClientRect()
              .top -
            document
              .querySelector('[data-site-navbar]')!
              .getBoundingClientRect().bottom
        )
      )
      .toBeGreaterThanOrEqual(0);
  });
}
