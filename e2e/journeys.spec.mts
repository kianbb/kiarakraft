import {
  addToCart,
  createListing,
  expect,
  locales,
  messages,
  onboardSeller,
  openPage,
  seededBowl,
  signIn,
  test,
  updateListing,
  type Locale,
  reloadPage,
} from './support.mjs';

for (const locale of locales) {
  const t = messages[locale];

  test(`${locale} home loads the hero and all five category pictures`, async ({
    page,
    isMobile,
  }) => {
    const categories = [
      'ceramics',
      'textiles',
      'jewelry',
      'woodwork',
      'painting',
    ] as const;
    for (const width of isMobile ? [360, 390] : [1280]) {
      await page.setViewportSize({ width, height: isMobile ? 844 : 800 });
      await openPage(page, locale);
      const main = page.getByRole('main');
      const hero = main.getByRole('img', { name: t.home.hero.imageAlt });
      await expect(hero).toHaveAttribute('loading', 'eager');
      await expect
        .poll(() =>
          hero.evaluate((image: HTMLImageElement) => image.naturalWidth)
        )
        .toBeGreaterThan(0);
      await expect(
        main.getByRole('link', {
          name: t.navigation.sellOnKiaraKraft,
          exact: true,
        })
      ).toHaveAttribute('href', `/${locale}/sell`);

      const links = main
        .getByRole('region', { name: t.home.featured.categories })
        .getByRole('link');
      await expect(links).toHaveCount(categories.length);
      for (const [index, category] of categories.entries()) {
        const link = links.nth(index);
        await expect(link).toHaveAccessibleName(t.categories[category]);
        await expect(link).toHaveAttribute(
          'href',
          `/${locale}/explore?category=${category}`
        );
        await link.scrollIntoViewIfNeeded();
        const picture = link.locator('img');
        await expect(picture).toHaveAttribute('loading', 'lazy');
        await expect
          .poll(() =>
            picture.evaluate((image: HTMLImageElement) => {
              if (!image.complete || !image.naturalWidth) return null;
              const url = new URL(image.currentSrc);
              if (url.origin !== location.origin) return null;
              return url.searchParams.get('url') ?? url.pathname;
            })
          )
          .toBe(`/categories/${category}.webp`);
      }

      const returnWindow = t.home.trust.returns.title.replace(
        '{days, number}',
        locale === 'fa' ? '۳۰' : '30'
      );
      await expect(main.getByText(returnWindow, { exact: true })).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      ).toBe(true);
    }
  });

  test(`${locale} a category without products shows none`, async ({ page }) => {
    await openPage(page, locale, '/explore?category=textiles');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { name: t.categories.textiles, exact: true })
    ).toBeVisible();
    await expect(main.getByRole('article')).toHaveCount(0);
    await expect(
      main.getByText(t.explore.noResults, { exact: true })
    ).toBeVisible();

    await openPage(
      page,
      locale,
      '/explore?category=synthetic-missing-category'
    );
    await expect(
      main.getByText(t.explore.noResults, { exact: true })
    ).toBeVisible();
    await expect(main.getByRole('article')).toHaveCount(0);
  });

  test(`${locale} Explore filters and header search follow browser history`, async ({
    page,
    isMobile,
  }) => {
    await openPage(page, locale, '/explore');
    const main = page.getByRole('main');
    const categories = main.getByRole('navigation', {
      name: t.explore.categoryNavigation,
    });
    await expect(categories.getByRole('link')).toHaveCount(6);
    const ceramics = categories.getByRole('link', {
      name: t.categories.ceramics,
      exact: true,
    });
    await ceramics.click();
    await expect(ceramics).toHaveAttribute('aria-current', 'true');
    await expect(
      main.getByRole('heading', { name: t.categories.ceramics, exact: true })
    ).toBeVisible();
    await expect(
      main.locator(`a[href="/${locale}/product/${seededBowl}"]`)
    ).toBeVisible();

    const from = main.getByLabel(t.explore.filters.minPrice, { exact: true });
    const to = main.getByLabel(t.explore.filters.maxPrice, { exact: true });
    const apply = main.getByRole('button', {
      name: t.explore.apply,
      exact: true,
    });
    const showFilters = async () => {
      if (isMobile && !(await to.isVisible())) {
        await main
          .getByRole('button', { name: new RegExp(t.explore.filters.label) })
          .click();
      }
    };
    await showFilters();
    await from.fill('۲۰۰٬۰۰۰');
    await to.fill('۱۵۰٬۰۰۰');
    await apply.click();
    await expect(main.getByRole('alert')).toHaveText(
      t.explore.filters.invalidRange
    );
    await expect(to).toHaveAttribute('aria-invalid', 'true');
    await from.fill('۵۰٬۰۰۰');
    await apply.click();
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('category') === 'ceramics' &&
        url.searchParams.get('minPrice') === '50000' &&
        url.searchParams.get('maxPrice') === '150000'
    );

    const format = new Intl.NumberFormat(locale);
    const priceChip = main.getByRole('link', {
      name: t.explore.removeFilter.replace(
        '{filter}',
        t.explore.priceFrom.replace('{price, number}', format.format(50000))
      ),
      exact: true,
    });
    await priceChip.click();
    await expect(priceChip).toHaveCount(0);
    await showFilters();
    await expect(from).toHaveValue('');
    await expect(to).toHaveValue(format.format(150000));

    await openPage(
      page,
      locale,
      '/explore?category=ceramics&maxPrice=150000&page=9999999999999999999'
    );
    await expect(
      main.locator(`a[href="/${locale}/product/${seededBowl}"]`)
    ).toBeVisible();
    const search = page.getByRole('searchbox', { name: t.navigation.search });
    await expect(search).toHaveCount(1);
    const query = 'zzzxqnoresultsqtxzzz';
    await search.fill(query);
    await search.press('Enter');
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('q') === query &&
        url.searchParams.get('category') === 'ceramics' &&
        url.searchParams.get('maxPrice') === '150000' &&
        !url.searchParams.has('page')
    );
    await expect(search).toHaveValue(query);
    await expect(
      main.getByRole('heading', {
        name: t.explore.searchResultsFor.replace('{query}', query),
        exact: true,
      })
    ).toBeVisible();
    await expect(
      main.getByText(t.explore.noSearchResults, { exact: true })
    ).toBeVisible();
    await expect(
      main.getByRole('link', { name: t.explore.clearFilters })
    ).toHaveCount(1);
    await expect(ceramics).toHaveAttribute('aria-current', 'true');

    // Text typed while results load must survive their arrival.
    const release = Promise.withResolvers<void>();
    await page.route('**/explore?*q=zzzslow*', async route => {
      await release.promise;
      await route.fallback();
    });
    await search.fill('zzzslow');
    await search.press('Enter');
    await search.fill('zzzslow blue');
    release.resolve();
    await expect(page).toHaveURL(
      url => url.searchParams.get('q') === 'zzzslow'
    );
    await expect(
      main.getByRole('heading', {
        name: t.explore.searchResultsFor.replace('{query}', 'zzzslow'),
        exact: true,
      })
    ).toBeVisible();
    await expect(search).toHaveValue('zzzslow blue');
    await page.goBack();
    await expect(search).toHaveValue(query);

    await page.goBack();
    await expect(search).toHaveValue('');
    await expect(ceramics).toHaveAttribute('aria-current', 'true');
    await showFilters();
    await expect(to).toHaveValue(format.format(150000));
    await expect(
      main.getByRole('combobox', { name: t.explore.filters.sortBy })
    ).toHaveValue('newest');
  });

  test(`${locale} Explore fits at mobile and desktop widths with large browser text`, async ({
    page,
    isMobile,
  }) => {
    for (const width of isMobile ? [360, 390] : [1280]) {
      await page.setViewportSize({ width, height: 844 });
      await openPage(
        page,
        locale,
        '/explore?category=ceramics&minPrice=50000&maxPrice=150000&verified=true'
      );
      const main = page.getByRole('main');
      await expect(
        main.getByRole('heading', { name: t.categories.ceramics, exact: true })
      ).toBeVisible();
      const disclosure = main.getByRole('button', {
        name: new RegExp(t.explore.filters.label),
      });
      if (isMobile) await disclosure.click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBeLessThanOrEqual(width);
      await page.addStyleTag({ content: 'html { font-size: 32px }' });
      expect(
        await main.evaluate(element => element.scrollWidth)
      ).toBeLessThanOrEqual(width);
    }
  });

  test(`${locale} prices stay readable with large browser text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, locale);
    await page.addStyleTag({ content: 'html { font-size: 32px }' });
    const card = page.getByRole('main').getByRole('article').first();
    const numberLines = () =>
      card.evaluate(element => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const number = /[\d۰-۹]+(?:[,٬][\d۰-۹]{3})+/.exec(node.textContent!);
          if (!number) continue;
          const range = document.createRange();
          range.setStart(node, number.index);
          range.setEnd(node, number.index + number[0].length);
          return new Set([...range.getClientRects()].map(box => box.top)).size;
        }
        return 0;
      });
    expect(await numberLines()).toBe(1);
    // The check must notice a card too narrow for its price.
    await card.evaluate(element => (element.style.width = '110px'));
    expect(await numberLines()).toBeGreaterThan(1);
  });

  test(`${locale} seller lists, operator publishes, buyer orders and operator fulfils`, async ({
    scenario,
  }) => {
    test.setTimeout(240_000);
    const [seller, operator, buyer] = await test.step(
      'Open seller, operator and buyer sessions',
      async () => {
        const seller = await scenario.newPage();
        const operator = await scenario.newPage();
        const buyer = await scenario.newPage();
        return [seller, operator, buyer] as const;
      },
      { timeout: 15_000 }
    );
    const shop = await test.step(
      'Register the seller and complete manual onboarding',
      () => onboardSeller(seller, operator, scenario, locale),
      { timeout: 30_000 }
    );
    const { slug, editPath, productId } = await test.step(
      'Upload photos and submit the listing',
      async () => {
        await scenario.addEarlierReviews();
        return createListing(seller, scenario, locale);
      },
      { timeout: 25_000 }
    );

    const productPath = `/product/${slug}`;
    const queueRoute = '/admin/moderation';
    const listing = operator.getByRole('article').filter({
      has: operator.getByRole('heading', { name: scenario.title, exact: true }),
    });
    const approve = listing.getByRole('button', {
      name: t.admin.approve,
      exact: true,
    });
    const sellerListing = seller.getByRole('article').filter({
      has: seller.getByRole('heading', { name: scenario.title, exact: true }),
    });
    const queue = await test.step(
      'Find the unpublished listing and its gallery in the moderation queue',
      async () => {
        await buyer.goto(`/${locale}${productPath}`);
        await expect(
          buyer.getByRole('heading', {
            level: 1,
            name: messages[locale].product.notFound,
            exact: true,
          })
        ).toBeVisible();

        await reloadPage(operator);
        const queueLink = operator
          .getByRole('article')
          .getByRole('link', { name: t.admin.waitingProducts.split(' · ')[0] });
        await expect(queueLink).toHaveAttribute(
          'href',
          `/${locale}${queueRoute}`
        );
        await queueLink.click();
        await expect(operator).toHaveURL(`/${locale}${queueRoute}`);
        const pager = operator.getByRole('navigation', {
          name: t.admin.productModeration,
          exact: true,
        });
        const next = pager.getByRole('link', {
          name: t.admin.next,
          exact: true,
        });
        await expect(listing).toHaveCount(0);
        await expect(next).toBeVisible();
        while ((await next.isVisible()) && !(await listing.isVisible())) {
          const href = await next.getAttribute('href');
          if (!href)
            throw new Error('Moderation next page is missing its destination.');
          await next.click();
          await expect(operator).toHaveURL(href);
        }
        await expect(
          listing.getByRole('img', { name: 'synthetic-bowl.png', exact: true })
        ).toBeVisible();
        await expect(
          listing.getByRole('img', {
            name: 'synthetic-bowl-detail.png',
            exact: true,
          })
        ).toBeVisible();
        return queueRoute + new URL(operator.url()).search;
      },
      { timeout: 20_000 }
    );

    await test.step(
      'Reject a stale approval and record a rejection before publishing the resubmission',
      async () => {
        await updateListing(
          seller,
          locale,
          editPath,
          'The seller updated this synthetic listing during moderation.'
        );
        await scenario.waitForReview(slug);
        await approve.click();
        await expect(
          operator
            .getByRole('alert')
            .filter({ hasText: t.admin.moderationChanged })
        ).toBeVisible();
        await buyer.goto(`/${locale}${productPath}`);
        await expect(
          buyer.getByRole('heading', {
            level: 1,
            name: messages[locale].product.notFound,
            exact: true,
          })
        ).toBeVisible();

        const reason = 'Please clarify the synthetic listing description.';
        await openPage(operator, locale, queue);
        await listing
          .getByLabel(t.admin.moderationReason, { exact: true })
          .fill(reason);
        await listing
          .getByRole('button', { name: t.admin.reject, exact: true })
          .click();
        await expect(
          operator.getByText(t.admin.moderationRejected, { exact: true })
        ).toBeVisible();
        await expect(listing).toHaveCount(0);
        await openPage(seller, locale, '/seller/products');
        await expect(
          sellerListing.getByText(reason, { exact: true })
        ).toBeVisible();
        await sellerListing
          .getByRole('button', {
            name: t.seller.eligibility_rejected,
            exact: true,
          })
          .click();
        await expect(
          seller.getByRole('dialog').getByText(reason, { exact: true })
        ).toBeVisible();

        await updateListing(
          seller,
          locale,
          editPath,
          'The synthetic bowl was shaped by hand and glazed in the test studio.'
        );
        await scenario.waitForReview(slug);
        await openPage(operator, locale, queue);
        await approve.click();
        await expect(listing).toHaveCount(0);
        await openPage(seller, locale, '/seller/products');
        const view = sellerListing.getByRole('link', {
          name: t.seller.view,
          exact: true,
        });
        await expect(view).toBeVisible();
        await expect(view).toHaveAttribute(
          'href',
          `/${locale}/product/${slug}`
        );
        await openPage(buyer, locale, `/product/${slug}`);
        await expect(
          buyer.getByRole('heading', { name: scenario.title, exact: true })
        ).toBeVisible();
      },
      { timeout: 35_000 }
    );

    await test.step(
      'Verify the storefront and structured data use the public seller name',
      async () => {
        const shopLink = buyer.getByRole('link', {
          name: shop.shopName,
          exact: true,
        });
        await expect(
          buyer.getByText(shop.displayName, { exact: true })
        ).toBeVisible();
        await expect(shopLink).toHaveAttribute(
          'href',
          `/${locale}/shop/${shop.handle}`
        );
        await expect(
          buyer.getByText(shop.fullName, { exact: true })
        ).toHaveCount(0);
        const readStructuredProduct = () =>
          buyer
            .locator('script[type="application/ld+json"]')
            .evaluateAll(scripts =>
              scripts
                .map(script => JSON.parse(script.textContent ?? '{}'))
                .find(data => data['@type'] === 'Product')
            );
        await expect.poll(readStructuredProduct).toMatchObject({
          brand: { name: shop.displayName },
          offers: { seller: { name: shop.displayName } },
        });
        expect(JSON.stringify(await readStructuredProduct())).not.toContain(
          shop.fullName
        );
        await shopLink.click();
        await expect(
          buyer.getByRole('heading', { name: shop.shopName, exact: true })
        ).toBeVisible();
        await expect(
          buyer.getByText(shop.fullName, { exact: true })
        ).toHaveCount(0);
      },
      { timeout: 15_000 }
    );

    await test.step(
      'Save the approved listing in the buyer cart and wishlist',
      async () => {
        await scenario.resetCartRateLimits();
        await signIn(buyer, locale, 'buyer', `/${locale}${productPath}`);
        await expect(
          buyer.getByRole('heading', { name: scenario.title, exact: true })
        ).toBeVisible();
        await addToCart(buyer, locale);
        await buyer
          .getByRole('button', { name: t.product.addToWishlist })
          // The cards under "More like this" have the same button.
          .first()
          .click();
        await expect(
          buyer.getByRole('button', { name: t.product.removeFromWishlist })
        ).toBeEnabled();
      },
      { timeout: 20000 }
    );

    await test.step(
      'Reorder the gallery, verify withdrawal, and reapprove the listing',
      async () => {
        const sellerApi = `/api/seller/products/${productId}`;
        const images = await scenario.readListingImages(productId);
        expect(images).toHaveLength(2);
        const reorder = await seller.request.patch(`${sellerApi}/images`, {
          headers: { origin: new URL(seller.url()).origin },
          data: {
            order: images
              .toReversed()
              .map(({ id }, sortOrder) => ({ id, sortOrder })),
          },
          maxRedirects: 0,
          timeout: 10_000,
        });
        expect(
          reorder.status(),
          `PATCH ${sellerApi}/images should accept the gallery order`
        ).toBe(200);
        await buyer.goto(`/${locale}${productPath}`);
        await expect(
          buyer.getByRole('heading', {
            level: 1,
            name: messages[locale].product.notFound,
            exact: true,
          })
        ).toBeVisible();
        await openPage(buyer, locale, `/shop/${shop.handle}`);
        await expect(
          buyer.locator(`a[href="/${locale}${productPath}"]`)
        ).toHaveCount(0);
        await openPage(buyer, locale, '/account/wishlist');
        const saved = buyer
          .getByRole('article')
          .filter({ hasText: scenario.title });
        await expect(
          saved.getByText(t.cart.unavailable, { exact: true })
        ).toBeVisible();
        await expect(saved.locator('img')).toHaveCount(1);
        await expect(saved.getByRole('link')).toHaveCount(0);
        await saved
          .getByRole('button', { name: t.wishlist.remove, exact: true })
          .click();
        await expect(saved).toHaveCount(0);
        await openPage(buyer, locale, '/cart');
        const withdrawn = buyer
          .getByRole('article')
          .filter({ hasText: scenario.title });
        await expect(
          withdrawn.getByText(t.cart.unavailable, { exact: true })
        ).toBeVisible();
        await expect(
          buyer.getByRole('link', { name: t.cart.proceedToCheckout })
        ).toHaveCount(0);
        await withdrawn
          .getByRole('button', {
            name: t.cart.remove + ' — ' + scenario.title,
            exact: true,
          })
          .click();
        await expect(
          buyer.getByRole('heading', { name: t.cart.empty, exact: true })
        ).toBeVisible();
        await openPage(seller, locale, '/seller/products');
        await sellerListing
          .getByRole('button', {
            name: t.seller.eligibility_review,
            exact: true,
          })
          .click();
        await expect(
          seller
            .getByRole('dialog')
            .getByText(t.seller.galleryReviewDescription)
        ).toBeVisible();
        await openPage(operator, locale, queue);
        await expect(
          listing.getByText(t.admin.galleryReviewReason)
        ).toBeVisible();
        await expect(listing.getByRole('img').first()).toHaveAttribute(
          'alt',
          'synthetic-bowl-detail.png'
        );
        await approve.click();
        await expect(listing).toHaveCount(0);
        await openPage(buyer, locale, productPath);
      },
      { timeout: 25_000 }
    );

    await test.step(
      'Find the listing in the storefront and add it to the cart',
      async () => {
        await scenario.resetCartRateLimits();
        await openPage(buyer, locale, '');
        await expect(
          buyer
            .getByRole('main')
            .getByRole('heading', { name: t.home.hero.heading, exact: true })
        ).toBeVisible();
        await buyer
          .getByRole('main')
          .getByRole('link', { name: t.home.hero.cta, exact: true })
          .click();
        await expect(
          buyer.getByRole('heading', { name: t.explore.title, exact: true })
        ).toBeVisible();
        const search = buyer.getByRole('searchbox', {
          name: t.navigation.search,
        });
        await search.fill(scenario.search);
        await search.press('Enter');
        await expect(buyer).toHaveURL(
          url => url.searchParams.get('q') === scenario.search
        );
        await expect(
          buyer.getByRole('heading', {
            name: t.explore.searchResultsFor.replace(
              '{query}',
              scenario.search
            ),
            exact: true,
          })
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
          .locator('[data-site-navbar]')
          .getByRole('link', { name: new RegExp(t.navigation.cart) })
          .click();
        await expect(
          buyer.getByRole('main').getByRole('link', { name: scenario.title })
        ).toBeVisible();
      },
      { timeout: 20_000 }
    );

    await test.step(
      'Review two items and remove one in another tab before submitting',
      async () => {
        scenario.useSeededCart();
        await openPage(buyer, locale, `/product/${seededBowl}`);
        await addToCart(buyer, locale);
        await openPage(buyer, locale, '/cart');
        const seedLink = `a[href="/${locale}/product/${seededBowl}"]`;
        const seedTitle =
          locale === 'en' ? 'Synthetic Ceramic Bowl' : 'کاسه سفالی نمونه';
        await expect(buyer.locator(seedLink)).toHaveText(seedTitle);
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
          buyer.getByRole('radio', {
            name: t.checkout.bankTransfer,
            exact: true,
          })
        ).toBeChecked();
        await expect(buyer.getByText(seedTitle, { exact: true })).toBeVisible();
        const cartTab = await buyer.context().newPage();
        await openPage(cartTab, locale, '/cart');
        await cartTab
          .getByRole('button', {
            name: t.cart.remove + ' — ' + seedTitle,
            exact: true,
          })
          .click();
        await expect(cartTab.locator(seedLink)).toHaveCount(0);
        await cartTab.close();
        const [conflict] = await Promise.all([
          buyer.waitForResponse(
            response =>
              new URL(response.url()).pathname === '/api/orders' &&
              response.request().method() === 'POST'
          ),
          buyer
            .getByRole('button', { name: t.checkout.placeOrder, exact: true })
            .click(),
        ]);
        expect(conflict.status()).toBe(409);
        const notice = buyer
          .getByRole('alert')
          .filter({ hasText: t.checkout.cartChanged });
        await expect(notice).toContainText(seedTitle);
        await expect(notice).toContainText(t.checkout.reviewChanges);
        await expect(buyer.getByText(seedTitle, { exact: true })).toHaveCount(
          1
        );
        await expect(
          buyer.getByRole('main').getByText(scenario.title, { exact: true })
        ).toBeVisible();
        await expect(buyer).toHaveURL(`/${locale}/checkout`);
      },
      { timeout: 25_000 }
    );

    const orderId = await test.step(
      'Confirm the revised offline order and open its receipt',
      async () => {
        await buyer
          .getByRole('checkbox', { name: t.checkout.acknowledgeRevision })
          .check();
        await buyer
          .getByRole('button', {
            name: t.checkout.confirmRevisedOrder,
            exact: true,
          })
          .click();
        await expect(buyer).toHaveURL(
          url =>
            url.pathname === `/${locale}/order/placed` &&
            !url.searchParams.has('reason')
        );
        await expect(
          buyer.getByRole('heading', { name: t.order.success, exact: true })
        ).toBeVisible();
        await expect(
          buyer.getByRole('main').getByText(t.order.offlinePaymentInstructions)
        ).toBeVisible();
        const orderId = new URL(buyer.url()).searchParams.get('orderId');
        if (!orderId)
          throw new Error('Offline order confirmation omitted its order ID.');
        await expect(
          buyer.getByRole('main').getByText(orderId, { exact: true })
        ).toBeVisible();
        const receiptPath = `/${locale}/account/orders/${orderId}`;
        const viewOrder = buyer.getByRole('link', {
          name: t.order.viewOrder,
          exact: true,
        });
        await expect(viewOrder).toHaveAttribute('href', receiptPath);
        await viewOrder.click();
        await expect(buyer).toHaveURL(receiptPath);
        await expect(
          buyer.getByRole('heading', {
            name: t.orders.orderDetails,
            exact: true,
          })
        ).toBeVisible();
        await expect(
          buyer.getByRole('main').getByText(scenario.title, { exact: true })
        ).toBeVisible();
        const timeline = buyer.getByRole('region', { name: t.orders.timeline });
        await expect(timeline.locator('li p:first-child')).toHaveText([
          t.orders.orderPlaced,
        ]);
        await expect(
          buyer
            .getByRole('main')
            .locator('header')
            .getByText(t.orders.pending, { exact: true })
        ).toBeVisible();
        return orderId;
      },
      { timeout: 25_000 }
    );

    const number =
      locale === 'fa'
        ? orderId.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
        : orderId;
    const admin = t.operatorOrders;
    const orders = operator.getByRole('main');
    const orderLink = orders.locator(
      `a[href="/${locale}/admin/orders/${orderId}"]`
    );
    const dialog = operator.getByRole('dialog');
    const confirmChange = async (name: string) => {
      await orders.getByRole('button', { name, exact: true }).click();
      await expect(dialog).toContainText(number);
      await expect(dialog).toContainText(admin.email);
      await dialog.getByRole('button', { name: admin.accept }).click();
      await expect(orders.getByText(admin.saved)).toBeVisible();
    };
    const findInTab = async (status: 'PAID' | 'SHIPPED' | 'DELIVERED') => {
      await openPage(
        operator,
        locale,
        `/admin/orders?status=${status}&q=${orderId.slice(-8)}`
      );
      await expect(orderLink).toBeVisible();
      await orderLink.click();
      await expect(operator).toHaveURL(`/${locale}/admin/orders/${orderId}`);
    };
    await test.step(
      'Find the transfer by the end of the number and record the amount',
      async () => {
        await openPage(operator, locale, '/admin/orders');
        const search = orders.getByRole('searchbox', {
          name: admin.searchLabel,
        });
        await search.fill(number.slice(-8));
        await search.press('Enter');
        await expect(operator).toHaveURL(
          url => url.searchParams.get('q') === number.slice(-8)
        );
        await expect(orderLink).toContainText(admin.confirm);
        await orderLink.click();
        await orders.getByLabel(admin.amount).fill('۱۵۰٬۰۰۰');
        await orders.getByLabel(admin.reference).fill('رسید ۱۲۳');
        const stock = (count: number) =>
          locale === 'fa'
            ? `${count.toLocaleString('fa')} عدد موجود`
            : `${count} items in stock`;
        const card = '0000000000000018';
        const iban = 'IR220000000000000000000001';
        await expect(buyer.getByText(card, { exact: true })).toBeVisible();
        await expect(buyer.getByText(iban, { exact: true })).toBeVisible();
        await buyer
          .getByRole('region', { name: t.orders.orderItems })
          .locator(`a[href="/${locale}${productPath}"]`)
          .click();
        await expect(buyer).toHaveURL(`/${locale}${productPath}`);
        const placed = await buyer.context().newPage();
        await openPage(placed, locale, productPath);
        await expect(placed.getByText(stock(3), { exact: true })).toBeVisible();

        // Headless Chromium can keep both tabs visible. Drive the visibility
        // events explicitly, leaving the order check and refresh on the server.
        await openPage(placed, locale, `/order/placed?orderId=${orderId}`);
        const copy = placed.getByText(t.order.copyCard, { exact: true });
        await expect(copy).toBeVisible();
        const cardNumber = placed.getByText(card, { exact: true });
        await expect(cardNumber).toBeVisible();
        const panelHeight = () =>
          placed
            .locator('#transfer-heading')
            .evaluate(
              el => el.closest('section')!.getBoundingClientRect().height
            );
        const height = await panelHeight();
        await placed.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'hidden',
          });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(copy).toBeHidden();
        await expect(cardNumber).toBeHidden();
        expect(await panelHeight()).toBe(height);

        await confirmChange(admin.confirm);
        await buyer.bringToFront();
        await buyer.goBack();
        const expectConfirmed = async (page: typeof buyer) => {
          await expect(page).toHaveURL(`/${locale}/account/orders/${orderId}`);
          await expect(
            page
              .getByRole('region', { name: t.orders.timeline })
              .getByText(t.orders.paymentConfirmed, { exact: true })
          ).toBeVisible();
          await expect(page.locator('#transfer-heading')).toHaveCount(0);
          for (const text of [card, iban, t.order.copyCard, t.order.copyIban])
            await expect(page.getByText(text, { exact: true })).toHaveCount(0);
        };
        await expectConfirmed(buyer);
        await placed.bringToFront();
        // Check before the server can answer, in the same event turn.
        const visibility = await cardNumber.evaluate(el => {
          Reflect.deleteProperty(document, 'visibilityState');
          document.dispatchEvent(new Event('visibilitychange'));
          return getComputedStyle(el).visibility;
        });
        expect(visibility).toBe('hidden');
        await expectConfirmed(placed);
        await placed.close();
        await openPage(buyer, locale, productPath);
        await expect(buyer.getByText(stock(2), { exact: true })).toBeVisible();
        await openPage(buyer, locale, `/account/orders/${orderId}`);
        await expect(
          buyer
            .getByRole('region', { name: t.orders.timeline })
            .locator('li p:first-child')
        ).toHaveText([
          t.orders.orderPlaced,
          t.orders.paymentConfirmed,
          t.orders.preparingShipment,
        ]);
        await expect(
          orders.getByText(t.orders.paid, { exact: true })
        ).toBeVisible();
        await scenario.expectNotification(orderId, 'order_paid');
        await findInTab('PAID');
      },
      { timeout: 25_000 }
    );

    await test.step(
      'Ship and deliver the order',
      async () => {
        const tracking = `SYNTHETIC-${scenario.search}`;
        await orders.getByLabel(admin.trackingOptional).fill(tracking);
        await orders.getByLabel(admin.notes).fill('Internal packing note');
        await confirmChange(admin.send);
        await scenario.expectNotification(orderId, 'order_shipped');
        await findInTab('SHIPPED');
        await expect(orders.getByText('Internal packing note')).toBeVisible();
        await confirmChange(admin.deliver);
        await scenario.expectNotification(orderId, 'order_delivered');
        await findInTab('DELIVERED');
        await expect(orders.getByText(admin.delivered)).toBeVisible();
        await openPage(buyer, locale, `/order/${orderId}`);
        await expect(
          buyer.getByText(t.orders.delivered, { exact: true }).first()
        ).toBeVisible();
        await expect(
          buyer.getByText(tracking, { exact: true }).first()
        ).toBeVisible();
      },
      { timeout: 30_000 }
    );

    await test.step(
      'Remove the purchased cover and verify order history thumbnails',
      async () => {
        const [cover] = await scenario.readListingImages(productId);
        const removed = await seller.request.delete(
          `/api/seller/products/${productId}/images/${cover.id}`,
          {
            headers: { origin: new URL(seller.url()).origin },
            maxRedirects: 0,
            timeout: 10_000,
          }
        );
        // Status only: reading waited response bodies can hang in Chromium.
        // Integration tests assert that a referenced asset is not deleted.
        expect(removed.status()).toBe(200);
        await scenario.waitForReview(slug);

        await openPage(buyer, locale, '/account/orders');
        // Check the purchased thumbnail in history and on the receipt.
        // While the page streams, a hidden copy can sit outside the main area.
        const card = buyer
          .getByRole('main')
          .getByRole('listitem')
          .filter({
            has: buyer.locator(
              `a[href="/${locale}/account/orders/${orderId}"]`
            ),
          });
        const orderLink = card.getByRole('link');
        const thumbnails = [
          card.getByRole('img', { name: scenario.title, exact: true }),
          buyer.getByRole('img', { name: scenario.title, exact: true }),
        ];
        for (const [index, thumbnail] of thumbnails.entries()) {
          if (index === 1) await orderLink.click();
          await expect(thumbnail).toBeVisible();
          await expect
            .poll(() =>
              thumbnail.evaluate(
                (image: HTMLImageElement) =>
                  image.getBoundingClientRect().height > 0 &&
                  image.naturalWidth > 0
              )
            )
            .toBe(true);
        }
      },
      { timeout: 25_000 }
    );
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
      await page
        .getByRole('button', {
          name: messages[from].navigation.toggleMenu,
        })
        .click();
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
