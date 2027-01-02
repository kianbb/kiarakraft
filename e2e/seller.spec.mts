import { type Route } from '@playwright/test';
import { checkLayout } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  onboardSeller,
  openPendingMaker,
  openPage,
  signIn,
  test,
} from './support.mjs';

for (const locale of locales) {
  const { seller: t, orders } = messages[locale];

  for (const product of [true, false]) {
    const path = `/${locale}/seller/${product ? 'products/new' : 'profile'}`;
    test(`${locale} leaving the ${product ? 'product' : 'shop'} form preserves edits until confirmed`, async ({
      scenario,
      isMobile,
    }) => {
      const page = await scenario.newPage();
      const main = page.getByRole('main');
      const nav = page.locator('[data-site-navbar]');
      const logo = nav.getByRole('link', {
        name: messages[locale].navigation.brand,
        exact: true,
      });
      const back = main.getByRole('link', {
        name: product ? t.backToProducts : t.backToDashboard,
      });
      const field = main.getByLabel(product ? t.productTitle : t.bio, {
        exact: true,
      });
      const dialog = page.getByRole('dialog', { name: t.leaveQuestion });
      const stay = dialog.getByRole('button', { name: t.stay, exact: true });
      const leave = dialog.getByRole('button', { name: t.leave, exact: true });
      const prompts: string[] = [];
      page.on('dialog', async native => {
        prompts.push(native.type());
        await native.dismiss();
      });
      await signIn(page, locale, 'seller', path);
      await expect(field).toBeEnabled();
      await logo.click();
      await expect(page).toHaveURL('/' + locale);
      await page.goto(path);
      if (product)
        await expect(
          main.getByRole('button', { name: t.createProduct, exact: true })
        ).toBeEnabled();
      else
        await expect(
          main.getByRole('button', { name: t.changeHandle })
        ).toBeEnabled();
      await field.fill(scenario.title);
      // Stop each exempt click at the target, after the document guard.
      const passed = await back.evaluate(link => {
        const probe = document.createElement('a');
        probe.href = (link as HTMLAnchorElement).href;
        document.body.append(probe);
        let received = 0;
        probe.onclick = event => {
          event.preventDefault();
          received++;
        };
        const click = (options: MouseEventInit = {}) =>
          probe.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              cancelable: true,
              ...options,
            })
          );
        for (const options of [
          { ctrlKey: true },
          { metaKey: true },
          { shiftKey: true },
          { button: 1 },
        ])
          click(options);
        probe.target = '_blank';
        click();
        probe.target = '_self';
        probe.download = 'file';
        click();
        probe.removeAttribute('download');
        probe.href = '#main-content';
        click();
        probe.remove();
        return received;
      });
      expect(passed).toBe(7);
      await back.press('Enter');
      await expect(stay).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(leave).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(stay).toBeFocused();
      await checkLayout(page, isMobile, '[role="dialog"]');
      await page.keyboard.press('Escape');
      await expect(back).toBeFocused();
      await expect(field).toHaveValue(scenario.title);

      const search = nav.getByRole('searchbox');
      await search.fill('clay bowl');
      await search.press('Enter');
      await stay.click();
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('clay bowl');

      const menu = nav.locator('button[aria-controls="site-mobile-menu"]');
      if (isMobile) await menu.click();
      const language = nav.getByRole('combobox');
      await language.focus();
      await language.selectOption(locale === 'fa' ? 'en' : 'fa');
      await stay.click();
      await expect(language).toBeFocused();
      await expect(language).toHaveValue(locale);
      if (isMobile) await menu.click();

      await logo.click();
      await stay.click();
      await expect(logo).toBeFocused();
      await expect(field).toHaveValue(scenario.title);
      await expect(page).toHaveURL(path);
      const link = product ? logo : back;
      await link.click();
      await leave.click();
      await expect(page).toHaveURL('/' + locale + (product ? '' : '/seller'));
      expect(prompts).toEqual([]);
    });
  }

  test(`${locale} a cancelled navigation does not disable later warnings`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await signIn(page, locale, 'seller', `/${locale}/seller/products/new`);
    const title = page.getByLabel(t.productTitle, { exact: true });
    await title.fill(scenario.title);
    const dialog = page.getByRole('dialog', { name: t.leaveQuestion });
    // A navigation request that leaves the form mounted.
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('site:before-navigation', {
          cancelable: true,
          detail: () => {},
        })
      )
    );
    // The shared style keeps a margin and rounded corners on phones.
    const box = await dialog.boundingBox();
    const width = page.viewportSize()!.width;
    expect(box!.x).toBeGreaterThanOrEqual(8);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width - 8);
    await expect(dialog).not.toHaveCSS('border-top-left-radius', '0px');
    await dialog.getByRole('button', { name: t.leave, exact: true }).click();
    await title.fill(scenario.title + ' edited');
    expect(
      await page.evaluate(
        () =>
          !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
      )
    ).toBe(true);
    await page.getByRole('link', { name: t.backToProducts }).click();
    await expect(dialog).toBeVisible();
  });

  test(`${locale} leave uses the original seller destination after a header session failure`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    await signIn(page, locale, 'seller', `/${locale}/seller/profile`);
    await page.getByLabel(t.bio, { exact: true }).fill(scenario.title);
    const nav = page.locator('[data-site-navbar]');
    if (isMobile)
      await nav.locator('button[aria-controls="site-mobile-menu"]').click();
    const destination = `/${locale}/seller`;
    await nav
      .getByRole('link', {
        name: messages[locale].navigation.dashboard,
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog', { name: t.leaveQuestion });
    await expect(dialog).toBeVisible();
    await page.route('**/api/auth/session', route => route.abort('failed'));
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange'))
    );
    await expect(
      nav.locator(`a[href="/${locale}/sell"]`).first()
    ).toBeAttached();
    await dialog.getByRole('button', { name: t.leave, exact: true }).click();
    await expect(page).toHaveURL(destination);
    if (isMobile) await expect(nav.locator('#site-mobile-menu')).toBeHidden();
  });

  test(`${locale} a successful shop save closes an outstanding leave question`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    await signIn(page, locale, 'seller', `/${locale}/seller/profile`);
    const main = page.getByRole('main');
    const profile = await (
      await page.request.get('/api/seller/profile')
    ).json();
    const release = Promise.withResolvers<void>();
    await page.route('**/api/seller/profile', async route => {
      await release.promise;
      await route.fulfill({
        json: {
          ...profile,
          sellerProfile: { ...profile.sellerProfile, bio: scenario.title },
        },
      });
    });
    await main.getByLabel(t.bio, { exact: true }).fill(scenario.title);
    const back = main.getByRole('link', { name: t.backToDashboard });
    const dialog = page.getByRole('dialog', { name: t.leaveQuestion });
    try {
      await main.getByRole('button', { name: t.updateProfile }).click();
      await expect(main.getByRole('button', { name: t.saving })).toBeDisabled();
      await back.click();
      await expect(dialog).toBeVisible();
    } finally {
      release.resolve();
    }
    await expect(dialog).toHaveCount(0);
    await expect(back).toBeFocused();
    await expect(main.getByText(t.profileUpdated)).toBeVisible();
    await main.getByLabel(t.bio, { exact: true }).fill('Another change');
    await expect(dialog).toHaveCount(0);
  });

  test(`${locale} shop details, address conflict and photo retry`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    const main = page.getByRole('main');
    await signIn(page, locale, 'seller', `/${locale}/seller`);
    await openPage(page, locale, '/seller/onboarding');
    await expect(page).toHaveURL(`/${locale}/seller`);
    await expect(
      main.getByRole('link', { name: t.shopDetails })
    ).toHaveAttribute('href', `/${locale}/seller/profile`);
    await expect(main.locator('a[href$="/onboarding"]')).toHaveCount(0);
    await checkLayout(page, isMobile);
    await openPage(page, locale, '/seller/settings');
    await expect(page).toHaveURL(`/${locale}/seller/profile`);
    await expect(
      main.getByRole('heading', { name: t.shopDetails, exact: true })
    ).toBeVisible();
    await expect(main.getByLabel(t.email, { exact: true })).toHaveAttribute(
      'readonly',
      ''
    );
    const path = `/${locale}/shop/synthetic-studio`;
    await expect(main.locator(`a[href="${path}"]`)).toHaveText(
      new URL(path, page.url()).href
    );
    await checkLayout(page, isMobile);

    const bio = main.getByLabel(t.bio, { exact: true });
    await bio.fill('New handmade work');
    const save = main.getByRole('button', { name: t.updateProfile });
    const requests: unknown[] = [];
    await page.route('**/api/seller/profile', route => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ status: 409, json: { error: 'HANDLE_TAKEN' } });
    });
    await main.getByRole('button', { name: t.changeHandle }).click();
    await expect(main.getByText(t.handleWarning)).toBeVisible();
    const handle = main.getByLabel(t.newHandle);
    await handle.fill('bad handle');
    await save.click();
    await expect(handle).toBeFocused();
    expect(requests).toHaveLength(0);
    await handle.fill('taken');
    await save.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(main.getByText(t.handleTaken)).toBeVisible();
    await expect(handle).toBeFocused();
    await expect(bio).toHaveValue('New handmade work');
    expect(requests).toEqual([
      {
        expectedUserId: 'kk_local_seller',
        bio: 'New handmade work',
        handle: 'taken',
      },
    ]);
    await main.getByRole('button', { name: t.cancelHandle }).click();

    // Local runs have no configured image account.
    const imageUrl = '/categories/ceramics.webp';
    let uploads = 0;
    const replacement = '/categories/woodwork.webp';
    await page.route('**/api/upload/image', route => {
      uploads++;
      if (uploads === 2)
        return route.fulfill({
          status: 500,
          json: { error: 'Provider error' },
        });
      return route.fulfill({
        json: { success: true, url: uploads === 1 ? imageUrl : replacement },
      });
    });
    const group = main.getByRole('group', { name: t.profileImage });
    const picture = group.getByRole('img');
    const select = async (name: string) => {
      const chooser = page.waitForEvent('filechooser');
      await group.getByRole('button', { name }).click();
      await (await chooser).setFiles('e2e/fixtures/synthetic-bowl.png');
    };
    await select(t.choosePhoto);
    await expect(picture).toHaveAttribute('src', imageUrl);
    await select(t.replacePhoto);
    await expect(group.getByRole('alert')).toHaveText(t.uploadFailed);
    await expect(picture).toHaveAttribute('src', imageUrl);
    await expect(save).toBeDisabled();
    await checkLayout(page, isMobile);
    await group
      .getByRole('button', { name: messages[locale].cart.retry })
      .click();
    await expect(picture).toHaveAttribute('src', replacement);
    await expect(save).toBeEnabled();
    await group.getByRole('button', { name: t.removePhoto }).click();
    await expect(picture).toHaveCount(0);
    await expect(bio).toHaveValue('New handmade work');
    expect(uploads).toBe(3);
  });

  test(`${locale} saving a refused shop shows the new review status without reloading`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    const operator = await scenario.newPage();
    const admin = messages[locale].admin;
    await openPendingMaker(page, operator, scenario, locale);
    await operator
      .getByLabel(admin.makerMessage)
      .fill('Please revise the shop description.');
    await operator
      .getByRole('button', { name: admin.reject, exact: true })
      .click();
    await expect(
      operator
        .getByRole('article')
        .getByText(admin.makerStatus.REFUSED, { exact: true })
    ).toBeVisible();

    await openPage(page, locale, '/seller/profile');
    const main = page.getByRole('main');
    const refused = main.getByText(t.refusedVerificationDescription);
    await expect(refused).toBeVisible();
    const bio = main.getByLabel(t.bio, { exact: true });
    await bio.fill('Handmade ceramics');
    await main
      .getByRole('button', { name: t.updateProfile, exact: true })
      .click();
    await expect(main.getByText(t.manualVerificationDescription)).toBeVisible();
    await expect(refused).toHaveCount(0);
    await expect(bio).toHaveValue('Handmade ceramics');
    await expect(main.getByText(t.profileUpdated)).toBeVisible();
  });

  test(`${locale} a lost shop save can be checked and the address restored`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    const original = await onboardSeller(
      page,
      await scenario.newPage(),
      scenario,
      locale
    );
    const main = page.getByRole('main');
    const handle = main.getByLabel(t.newHandle);
    const name = main.getByLabel(t.displayName, { exact: true });
    const save = main.getByRole('button', { name: t.updateProfile });
    const cancel = main.getByRole('button', { name: t.cancelHandle });
    const path = '**/api/seller/profile';

    // Keep the failed PUT and its immediate recovery GET on the same
    // context router. Expiring a page route mid-save races the context
    // handler that supplies the test IP for the follow-up read.
    const context = page.context();
    const requests: string[] = [];
    const failWrite = (route: Route) => {
      const method = route.request().method();
      requests.push(method);
      return method === 'PUT'
        ? route.fulfill({ status: 500 })
        : route.fallback();
    };
    await context.route(path, failWrite);
    await main.getByRole('button', { name: t.changeHandle }).click();
    await handle.fill(scenario.search);
    await save.click();
    await expect(main.getByRole('alert')).toHaveText(t.profileNotSaved);
    await expect(handle).toHaveValue(scenario.search);

    await context.unroute(path, failWrite);
    expect(requests).toEqual(['PUT', 'GET']);

    for (const loseRead of [false, true]) {
      if (loseRead) {
        await main.getByRole('button', { name: t.changeHandle }).click();
        await handle.fill(scenario.search);
        await name.fill('Temporary public name');
        const city = main.getByLabel(t.city, { exact: true });
        await city.fill('Temporary city');
        await city.fill('');
      }

      // Let the real write commit, then lose its answer.
      const loseAnswer = async (route: Route) => {
        if (route.request().method() === 'GET')
          return loseRead ? route.abort('failed') : route.fallback();
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        return route.abort('failed');
      };
      await context.route(path, loseAnswer);
      await save.click();
      await expect(
        main.getByText(loseRead ? t.profileUnknown : t.profileUpdated)
      ).toBeVisible();
      await context.unroute(path, loseAnswer);
      expect((await scenario.readSellerShop()).handle).toBe(scenario.search);
      await expect(handle).toHaveValue(scenario.search);
      if (loseRead) {
        await expect(main.getByText(t.unsaved)).toHaveCount(0);
        await expect(name).toHaveValue('Temporary public name');
        await name.fill(original.displayName);
      } else {
        await expect(
          main.locator(`a[href="/${locale}/shop/${scenario.search}"]`)
        ).toBeVisible();
        await expect(save).toBeDisabled();
      }

      await cancel.click();
      await expect(save).toBeEnabled();
      const [retry] = await Promise.all([
        page.waitForRequest(
          request =>
            request.method() === 'PUT' &&
            new URL(request.url()).pathname === '/api/seller/profile'
        ),
        save.click(),
      ]);
      expect(retry.postDataJSON()).toEqual({
        expectedUserId: expect.any(String),
        handle: original.handle,
        ...(loseRead && { displayName: original.displayName, city: null }),
      });
      await expect(main.getByText(t.profileUpdated)).toBeVisible();
      expect(await scenario.readSellerShop()).toEqual({
        handle: original.handle,
        displayName: original.displayName,
      });
    }
    await main.getByRole('link', { name: t.backToDashboard }).click();
    await expect(page).toHaveURL(`/${locale}/seller`);
  });

  test(`${locale} seller reviews own items and confirms each change once`, async ({
    scenario,
    isMobile,
  }) => {
    const page = await scenario.newPage();
    const productId = await scenario.addBowlListing(3);
    await scenario.addSellerOrders(productId);
    await signIn(page, locale, 'seller', `/${locale}/seller`);
    const main = page.getByRole('main');
    const dialog = page.getByRole('dialog');
    await expect(
      main.getByRole('heading', { name: t.dashboard })
    ).toBeVisible();
    await checkLayout(page, isMobile);
    await expect(
      page.locator(`[data-site-navbar] a[href="/${locale}/sell"]`)
    ).toHaveCount(0);

    await main.getByRole('link', { name: t.manageProducts }).click();
    const product = main
      .getByRole('article')
      .filter({ hasText: scenario.title });
    await expect(product).toBeVisible();
    await checkLayout(page, isMobile);
    let deletes = 0;
    await page.route(`**/api/seller/products/${scenario.search}`, route => {
      expect(route.request().method()).toBe('DELETE');
      deletes++;
      return route.fulfill({
        status: 403,
        json: { error: 'Raw delete error' },
      });
    });
    const remove = product.getByRole('button', { name: t.deleteProduct });
    await remove.click();
    await expect(dialog).toContainText(scenario.title);
    await checkLayout(page, isMobile, '[role="dialog"]');
    await dialog.getByRole('button', { name: t.cancel }).click();
    await expect(remove).toBeFocused();
    expect(deletes).toBe(0);
    await remove.click();
    await dialog.getByRole('button', { name: t.deleteProduct }).click();
    await expect(main.getByRole('alert')).toContainText(t.notAllowed);
    await expect(main).not.toContainText('Raw delete error');
    expect(deletes).toBe(1);
    await expect(product).toBeVisible();

    await openPage(page, locale, '/seller/orders');
    await main
      .getByLabel(t.searchOrders)
      .fill(locale === 'fa' ? 'کاسه' : 'Blue bowl');
    await main.getByLabel(t.filterStatus).selectOption('PAID');
    await main.getByRole('button', { name: t.search, exact: true }).click();
    await expect(
      main.getByRole('link', { name: t.clearFilters })
    ).toBeVisible();
    await expect(main.getByRole('article')).toHaveCount(2);
    await main.getByRole('link', { name: t.clearFilters }).click();
    await expect(page).toHaveURL(`/${locale}/seller/orders`);
    const mixed = main
      .getByRole('article')
      .filter({ hasText: `${scenario.search}-mixed` });
    await expect(mixed).toContainText(t.supportDelivery);
    await expect(mixed).toContainText(
      locale === 'fa' ? 'کاسهٔ آبی' : 'Blue bowl'
    );
    await expect(mixed).toContainText(
      new Intl.NumberFormat(locale).format(80000)
    );
    await expect(main).not.toContainText('Other maker item');
    await expect(mixed.getByRole('button')).toHaveCount(0);
    await checkLayout(page, isMobile);

    const single = main
      .getByRole('article')
      .filter({ has: page.getByText(scenario.search, { exact: true }) });
    const ship = single.getByRole('button', { name: t.markShipped });
    const actions: string[] = [];
    const release = Promise.withResolvers<void>();
    await page.route(
      `**/api/seller/orders/${scenario.search}/status`,
      async route => {
        actions.push(route.request().postDataJSON().action);
        if (actions.length === 1) {
          await release.promise;
          await route.fulfill({ status: 409, json: { error: 'Raw conflict' } });
        } else if (actions.length === 2) {
          await route.abort('failed');
        } else await route.fallback();
      }
    );
    await ship.click();
    await expect(dialog).toContainText(t.confirmShipped);
    expect(actions).toEqual([]);
    await dialog
      .getByRole('button', { name: t.markShipped })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    await expect.poll(() => actions).toEqual(['mark_shipped']);
    await expect(dialog.getByRole('button', { name: t.saving })).toBeDisabled();
    release.resolve();
    await expect(main.getByRole('alert')).toContainText(t.orderChanged);
    await expect(main).not.toContainText('Raw conflict');
    await expect(single.getByText(orders.paid, { exact: true })).toBeVisible();
    expect(actions).toEqual(['mark_shipped']);

    await ship.click();
    await dialog.getByRole('button', { name: t.markShipped }).click();
    await expect(main.getByRole('alert')).toContainText(t.connectionFailed);
    await main.getByRole('button', { name: t.reload }).click();
    await expect(main.getByRole('alert')).toHaveCount(0);
    await ship.click();
    await dialog.getByRole('button', { name: t.markShipped }).click();
    await expect(main.getByText(t.savedShipped)).toBeVisible();
    await expect(
      single.getByText(orders.shipped, { exact: true })
    ).toBeVisible();
    await single.getByRole('button', { name: t.markDelivered }).click();
    await expect(dialog).toContainText(t.confirmDelivered);
    await dialog.getByRole('button', { name: t.markDelivered }).click();
    await expect(main.getByText(t.savedDelivered)).toBeVisible();
    await expect(
      single.getByText(orders.delivered, { exact: true })
    ).toBeVisible();
    expect(actions).toEqual([
      'mark_shipped',
      'mark_shipped',
      'mark_shipped',
      'mark_delivered',
    ]);
    await expect(single.getByRole('button')).toHaveCount(0);

    // A lost connection looks like a sign-out to next-auth. Keep the page.
    const wake = () =>
      page.evaluate(() =>
        document.dispatchEvent(new Event('visibilitychange'))
      );
    const shopLink = page.locator(
      `[data-site-navbar] a[href="/${locale}/seller"]`
    );
    await page.context().setOffline(true);
    await wake();
    // The header believes it; the page stays.
    await expect(shopLink).toHaveCount(0);
    await expect(single).toBeVisible();
    await page.context().setOffline(false);
    await expect(shopLink).not.toHaveCount(0);
    await expect(single).toBeVisible();

    // Signing out elsewhere must take the buyers' addresses off this screen.
    await page.context().clearCookies();
    // next-auth tells the other tabs in this way.
    await page.evaluate(() =>
      new BroadcastChannel('next-auth').postMessage({
        event: 'session',
        data: { trigger: 'signout' },
      })
    );
    await expect(page).toHaveURL(new RegExp(`/${locale}/auth/login`));
    await expect(page.getByText(scenario.search)).toHaveCount(0);
  });
}
