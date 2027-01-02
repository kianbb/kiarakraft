import sharp from 'sharp';
import { checkLayout } from './layout.mjs';
import {
  createListing,
  expect,
  imageUrl,
  locales,
  messages,
  openPage,
  seededBowl,
  signIn,
  test,
  reloadPage,
} from './support.mjs';

for (const locale of locales) {
  const {
    seller: t,
    categories,
    cart,
    productFacts: labels,
    admin,
  } = messages[locale];

  test(
    locale + ' a maker submits product details for review and publication',
    async ({ scenario, isMobile }) => {
      const seller = await scenario.newPage();
      const buyer = await scenario.newPage();
      const operator = await scenario.newPage();
      await openPage(buyer, locale, '/product/' + seededBowl);
      await expect(
        buyer.getByRole('heading', { name: labels.heading, exact: true })
      ).toHaveCount(0);

      await signIn(seller, locale, 'seller', '/' + locale + '/seller');
      const { slug, editPath } = await createListing(seller, scenario, locale);
      await seller.goto(editPath);
      const form = seller.getByRole('main');
      const save = form.getByRole('button', {
        name: t.updateProduct,
        exact: true,
      });
      await expect(save).toBeEnabled();
      const facts = [
        [labels.material, 'گل رس قرمز'],
        [labels.technique, 'x'.repeat(160)],
        [labels.region, 'لالجین'],
        [labels.dimensions, 'قطر ۲۰ و ارتفاع ۸ سانتی‌متر'],
        [labels.care, 'Wash by hand'],
      ] as const;
      for (const [name, value] of facts)
        await form.getByLabel(name, { exact: true }).fill(value);
      const technique = form.getByLabel(labels.technique, { exact: true });
      await technique.fill('x'.repeat(161));
      await save.click();
      await expect(technique).toBeFocused();
      await expect(technique).toHaveAttribute('aria-invalid', 'true');
      await expect(form.getByLabel(labels.care, { exact: true })).toHaveValue(
        'Wash by hand'
      );
      await technique.fill(facts[1][1]);
      await checkLayout(seller, isMobile);
      await save.click();
      await expect(seller).toHaveURL('/' + locale + '/seller/products');
      await seller.goto(editPath);
      await expect(technique).toHaveValue('x'.repeat(160));
      await buyer.goto('/' + locale + '/product/' + slug);
      await expect(
        buyer.getByRole('heading', {
          level: 1,
          name: messages[locale].product.notFound,
          exact: true,
        })
      ).toBeVisible();

      await signIn(
        operator,
        locale,
        'admin',
        '/' + locale + '/admin/moderation'
      );
      const listing = operator
        .getByRole('article')
        .filter({ hasText: scenario.title });
      const expected = facts.map(([, value]) => value);
      await expect(
        listing.getByRole('heading', { name: labels.heading, exact: true })
      ).toBeVisible();
      await expect(listing.locator('dl').first().locator('dd')).toHaveText(
        expected
      );
      await checkLayout(operator, isMobile);
      await listing
        .getByRole('button', { name: admin.approve, exact: true })
        .click();
      await expect(listing).toHaveCount(0);
      await openPage(buyer, locale, '/product/' + slug);
      const main = buyer.getByRole('main');
      const heading = main.getByRole('heading', {
        name: labels.heading,
        exact: true,
      });
      await expect(heading).toBeVisible();
      const details = heading.locator('..').locator('dl');
      await expect(details.locator('dt')).toHaveText(
        facts.map(([name]) => name)
      );
      const values = details.locator('dd');
      await expect(values).toHaveText(expected);
      await expect(values.first()).toHaveAttribute('dir', 'auto');
      if (locale === 'en')
        await expect(values.first()).toHaveAttribute('lang', 'fa');
      await checkLayout(buyer, isMobile);
    }
  );

  test(
    locale +
      ' maker retries one phone photo and keeps the listing after a failed save',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/new'
      );
      const main = page.getByRole('main');
      const submit = main.getByRole('button', { name: t.createProduct });
      await submit.click();
      await expect(
        main.getByRole('button', { name: t.chooseImages })
      ).toBeFocused();

      // Chromium can omit file bytes from DevTools multipart requests.
      // Inspect the FormData at fetch, leaving the real browser upload intact.
      const large = await sharp({
        create: {
          width: 3000,
          height: 2000,
          channels: 3,
          background: '#286153',
        },
      })
        .png({ compressionLevel: 0 })
        .toBuffer();
      expect(large.length).toBeGreaterThan(5 * 1024 * 1024);
      const small = await sharp(large).resize(800).png().toBuffer();
      const uploaded = await page.evaluateHandle(() => {
        const files: File[] = [];
        const send = window.fetch.bind(window);
        window.fetch = (url, init) => {
          if (url === '/api/upload/image' && init?.body instanceof FormData)
            files.push(init.body.get('file') as File);
          return send(url, init);
        };
        return files;
      });
      let requests = 0;
      await page.route('**/api/upload/image', async route => {
        if (++requests === 2)
          return route.fulfill({
            status: 500,
            json: { error: 'Private error' },
          });
        return route.fulfill({ json: { success: true, url: imageUrl } });
      });
      await main.locator('input[type=file]').setInputFiles([
        { name: 'phone.png', mimeType: 'image/png', buffer: large },
        { name: 'detail.png', mimeType: 'image/png', buffer: small },
        { name: 'base.png', mimeType: 'image/png', buffer: small },
      ]);
      const gallery = main.getByRole('listitem');
      await expect(gallery).toHaveCount(2);
      await expect(main.getByRole('alert')).toContainText('detail.png');
      expect(requests).toBe(3);
      const result = await uploaded.evaluate(async files => {
        const bitmap = await createImageBitmap(files[0]);
        const dimensions = [bitmap.width, bitmap.height];
        bitmap.close();
        return {
          size: files[0].size,
          type: files[0].type,
          dimensions,
          unchanged: Array.from(new Uint8Array(await files[2].arrayBuffer())),
        };
      });
      expect(result.size).toBeLessThanOrEqual(1_800_000);
      expect(result.type).toBe('image/jpeg');
      expect(result.dimensions).toEqual([2000, 1333]);
      expect(Buffer.from(result.unchanged)).toEqual(small);
      await main.getByRole('button', { name: cart.retry }).press('Enter');
      await expect(gallery).toHaveCount(3);
      expect(requests).toBe(4);
      expect(
        await uploaded.evaluate(files => files.map(file => file.name))
      ).toEqual(['phone.jpg', 'detail.png', 'base.png', 'detail.png']);
      const title = main.getByLabel(t.productTitle, { exact: true });
      const description = main.getByLabel(t.productDescription, {
        exact: true,
      });
      await title.fill(scenario.title);
      await description.fill('A better fit between the handles.');
      await main.getByRole('radio', { name: categories.ceramics }).check();
      await main.getByLabel(t.productPrice).fill('۱٬۲۰۰٬۰۰۰');
      await main.getByLabel(t.productStock).fill('۳');
      await main.getByLabel(t.productTags).fill('سفال، bowl');
      await main.getByLabel(labels.material, { exact: true }).fill('Clay');
      let saves = 0;
      await page.route('**/api/seller/products', route => {
        expect(route.request().postDataJSON().facts).toEqual({
          material: 'Clay',
        });
        expect(route.request().postDataJSON().expectedUserId).toBe(
          'kk_local_seller'
        );
        saves++;
        return route.fulfill({ status: 500, json: { error: 'Private error' } });
      });
      await submit.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await expect(main.getByRole('alert')).toContainText(t.productSaveFailed);
      expect(saves).toBe(1);
      await expect(main).not.toContainText('Private error');
      await expect(title).toHaveValue(scenario.title);
      await expect(description).toHaveValue(
        'A better fit between the handles.'
      );
      await expect(main.getByLabel(t.productTags)).toHaveValue('سفال، bowl');
      await expect(
        main.getByLabel(labels.material, { exact: true })
      ).toHaveValue('Clay');
      await expect(gallery).toHaveCount(3);
      await checkLayout(page, isMobile);
      // Even with a valid draft and three photos, losing access must block
      // both the Save button and implicit submission from a text field.
      await page.route('**/api/upload/image', route =>
        route.fulfill({ status: 403 })
      );
      await main.locator('input[type=file]').setInputFiles({
        name: 'denied.png',
        mimeType: 'image/png',
        buffer: small,
      });
      await expect(main).toContainText(t.uploadAccessDenied);
      await expect(submit).toBeDisabled();
      await title.evaluate((input: HTMLInputElement) =>
        input.form!.requestSubmit()
      );
      await expect(submit).toBeDisabled();
      expect(saves).toBe(1);
    }
  );

  test(
    locale + ' photo focus survives frames that run before the React commit',
    async ({ scenario }) => {
      const page = await scenario.newPage();
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/new'
      );
      const main = page.getByRole('main');
      await expect(
        main.getByRole('button', { name: t.createProduct, exact: true })
      ).toBeEnabled();
      await main.getByRole('checkbox', { name: t.reviewBeforeUpload }).check();
      let attempts = 0;
      await page.route('**/api/upload/image', route =>
        ++attempts === 1
          ? route.fulfill({ status: 500 })
          : route.fulfill({ json: { success: true, url: imageUrl } })
      );
      const buffer = await sharp({
        create: { width: 800, height: 600, channels: 3, background: 'white' },
      })
        .png()
        .toBuffer();

      // Run frame callbacks on the requesting stack. In particular the old
      // focusChoice ran before setWaiting could mount Adjust and even before
      // run's finally could clear busy. Keep nested frame loops asynchronous.
      const frames = await page.evaluateHandle(() => {
        const native = window.requestAnimationFrame;
        function early(callback: FrameRequestCallback) {
          window.requestAnimationFrame = native;
          try {
            callback(performance.now());
            return 0;
          } finally {
            window.requestAnimationFrame = early;
          }
        }
        window.requestAnimationFrame = early;
        return () => {
          window.requestAnimationFrame = native;
        };
      });
      try {
        await main.locator('input[type=file]').setInputFiles(
          ['first.png', 'second.png'].map(name => ({
            name,
            mimeType: 'image/png',
            buffer,
          }))
        );
        const first = main.getByRole('group', { name: 'first.png' });
        const adjust = first.getByRole('button', { name: t.adjustPhoto });
        await expect(adjust).toBeFocused();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('button', { name: t.cancel }).press('Enter');
        await expect(adjust).toBeFocused();
        await page.keyboard.press('Enter');
        await dialog.getByRole('button', { name: t.usePhoto }).press('Enter');
        await expect(first.getByRole('alert')).toContainText(t.uploadFailed);
        await expect(adjust).toBeFocused();
        await first.getByRole('button', { name: cart.retry }).press('Enter');
        await expect(
          main.getByRole('listitem').getByRole('heading')
        ).toBeFocused();
        await main.getByRole('button', { name: t.skipPhoto }).press('Enter');
        await expect(
          main.getByRole('group', { name: 'second.png' })
        ).toHaveCount(0);
        await expect(main.locator('#photo-title')).toBeFocused();
        expect(attempts).toBe(2);
      } finally {
        await frames.evaluate(restore => restore());
      }
    }
  );

  test(
    locale + ' maker adjusts and retries a four-corner photo with the keyboard',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/' + id + '/edit'
      );
      const main = page.getByRole('main');
      await expect(
        main.getByRole('button', { name: t.updateProduct, exact: true })
      ).toBeEnabled();
      const dialog = page.getByRole('dialog');
      const button = (name: string) =>
        dialog.getByRole('button', { name, exact: true });
      const slider = (name: string) =>
        dialog.getByRole('slider', { name, exact: true });
      const square = dialog.getByRole('radio', { name: t.squareCrop });
      const bytes = await sharp({
        create: { width: 1000, height: 800, channels: 3, background: 'white' },
      })
        .composite(
          ['red', 'lime', 'blue', 'yellow'].map((background, i) => ({
            input: {
              create: {
                width: 500,
                height: 400,
                channels: 3 as const,
                background,
              },
            },
            left: (i % 2) * 500,
            top: Math.floor(i / 2) * 400,
          }))
        )
        .png()
        .toBuffer();
      const sent = await page.evaluateHandle(() => {
        const bodies: FormData[] = [];
        const send = window.fetch.bind(window);
        window.fetch = (url, init) => {
          if (init?.body instanceof FormData) bodies.push(init.body);
          return send(url, init);
        };
        return bodies;
      });
      let attempts = 0;
      await page.route(
        '**/api/seller/products/' + id + '/images',
        async route => {
          if (++attempts === 1) return route.abort('failed');
          const key = await sent.evaluate(bodies =>
            String(bodies[0].get('uploadId'))
          );
          return route.fulfill({
            json: {
              success: true,
              images: [
                {
                  id: 'adjusted',
                  url: imageUrl.replace(
                    'synthetic-bowl',
                    key + '-' + crypto.randomUUID()
                  ),
                  alt: null,
                },
              ],
            },
          });
        }
      );
      const review = main.getByRole('checkbox', { name: t.reviewBeforeUpload });
      await review.press('Space');
      await expect(review).toBeChecked();
      const picker = page.waitForEvent('filechooser');
      await main.getByRole('button', { name: t.chooseImages }).press('Enter');
      await (
        await picker
      ).setFiles({ name: 'corners.png', mimeType: 'image/png', buffer: bytes });
      const adjust = main.getByRole('button', {
        name: t.adjustPhoto,
        exact: true,
      });
      await expect(adjust).toBeFocused();
      await page.keyboard.press('Enter');
      await button(t.turnRight).press('Enter');
      await button(t.cancel).press('Enter');
      await expect(adjust).toBeFocused();
      expect(attempts).toBe(0);
      await page.keyboard.press('Enter');
      const preview = dialog.locator('canvas');
      const corner = () =>
        preview.evaluate(canvas => {
          const context = (canvas as HTMLCanvasElement).getContext('2d')!;
          return Array.from(context.getImageData(10, 10, 1, 1).data);
        });
      await expect.poll(corner).toEqual([255, 0, 0, 255]);
      await button(t.turnRight).press('Enter');
      await expect.poll(corner).toEqual([0, 0, 255, 255]);
      await slider(t.brightness).press('End');
      await square.press('Space');
      await button(t.showOriginal).press('Enter');
      await expect.poll(corner).toEqual([255, 0, 0, 255]);
      await expect(button(t.usePhoto)).toBeDisabled();
      await button(t.showChanges).press('Enter');
      await expect.poll(corner).toEqual([0, 0, 255, 255]);
      await dialog.getByRole('radio', { name: t.wholePhoto }).press('Space');
      await expect(slider(t.cropSize)).toHaveCount(0);
      await button(t.resetPhoto).press('Enter');
      await expect(slider(t.brightness)).toHaveValue('100');
      await expect.poll(corner).toEqual([255, 0, 0, 255]);
      await button(t.turnLeft).press('Enter');
      await expect.poll(corner).toEqual([0, 255, 0, 255]);
      await slider(t.brightness).press('ArrowRight');
      await square.press('Space');
      await slider(t.cropSize).press('Home');
      await slider(t.cropLeft).press('End');
      await slider(t.cropTop).press('End');
      await expect(slider(t.cropSize)).toHaveValue('400');
      await expect(slider(t.cropLeft)).toHaveValue('400');
      await expect(slider(t.cropTop)).toHaveValue('600');
      await checkLayout(page, isMobile, '[role="dialog"]');
      await button(t.usePhoto).press('Enter');
      await expect(main.getByRole('alert')).toContainText(t.uploadFailed);
      await expect(adjust).toBeFocused();
      // This adjusted photo is still waiting for a retry, with no text edits.
      const back = main.getByRole('link', { name: t.backToProducts });
      await back.click();
      await page
        .getByRole('dialog', { name: t.leaveQuestion })
        .getByRole('button', { name: t.stay })
        .click();
      await expect(back).toBeFocused();
      await adjust.press('Enter');
      await expect(slider(t.brightness)).toHaveValue('120');
      await expect(slider(t.cropTop)).toHaveValue('600');
      await button(t.resetPhoto).press('Enter');
      await button(t.cancel).press('Enter');
      await expect(adjust).toBeFocused();
      await main.getByRole('button', { name: cart.retry }).press('Enter');
      await expect(main.locator('#photo-adjusted')).toBeFocused();
      expect(attempts).toBe(2);
      const uploads = await sent.evaluate(bodies =>
        Promise.all(
          bodies.map(async body => ({
            key: body.get('uploadId'),
            adjustment: JSON.parse(String(body.get('adjustment'))),
            bytes: Array.from(
              new Uint8Array(await (body.get('files') as File).arrayBuffer())
            ),
          }))
        )
      );
      expect(uploads).toHaveLength(2);
      expect(uploads[0]).toEqual(uploads[1]);
      expect(uploads[0].key).toBeTruthy();
      expect(uploads[0].adjustment).toEqual({
        turns: 3,
        brightness: 120,
        crop: { left: 400, top: 600, size: 400 },
      });
      expect(Buffer.from(uploads[0].bytes)).toEqual(bytes);
    }
  );

  test(
    locale +
      ' small and dark photos wait for approval while good photos upload',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/new'
      );
      const main = page.getByRole('main');
      await expect(
        main.getByRole('button', { name: t.createProduct, exact: true })
      ).toBeEnabled();
      const file = async (name: string, width: number, background: string) => ({
        name,
        mimeType: 'image/png',
        buffer: await sharp({
          create: { width, height: 300, channels: 3, background },
        })
          .png()
          .toBuffer(),
      });
      let uploads = 0;
      await page.route('**/api/upload/image', route => {
        uploads++;
        return route.fulfill({ json: { success: true, url: imageUrl } });
      });
      await main
        .locator('input[type=file]')
        .setInputFiles([
          await file('small.png', 799, 'white'),
          await file('ok.png', 800, 'white'),
          await file('dark.png', 800, '#141414'),
        ]);
      const small = main.getByRole('group', { name: 'small.png' });
      const dark = main.getByRole('group', { name: 'dark.png' });
      await expect(small).toContainText(t.smallPhoto);
      await expect(small).not.toContainText(t.darkPhoto);
      await expect(dark).toContainText(t.darkPhoto);
      await expect(dark).not.toContainText(t.smallPhoto);
      expect(uploads).toBe(1);
      await checkLayout(page, isMobile);
      await small.getByRole('button', { name: t.adjustPhoto }).press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(
        dialog.getByRole('radio', { name: t.squareCrop })
      ).toBeDisabled();
      await dialog.getByRole('button', { name: t.cancel }).press('Enter');
      for (const group of [small, dark]) {
        await group.getByRole('button', { name: t.useAnyway }).press('Enter');
        await expect(group).toHaveCount(0);
      }
      await expect(main.getByRole('listitem')).toHaveCount(3);
      expect(uploads).toBe(3);
      await main.getByRole('checkbox', { name: t.reviewBeforeUpload }).check();
      await main
        .locator('input[type=file]')
        .setInputFiles(await file('optional.png', 800, 'white'));
      const optional = main.getByRole('group', { name: 'optional.png' });
      await expect(optional).toBeVisible();
      expect(uploads).toBe(3);
      await optional.getByRole('button', { name: t.usePhoto }).click();
      await expect(main.getByRole('listitem')).toHaveCount(4);
      expect(uploads).toBe(4);
    }
  );

  test(
    locale +
      ' a dragged crop cannot replace an earlier upload with a lost answer',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      const api = '/api/seller/products/' + id;
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/' + id + '/edit'
      );
      const main = page.getByRole('main');
      await expect(
        main.getByRole('button', { name: t.updateProduct, exact: true })
      ).toBeEnabled();
      const rows = main.getByRole('listitem');
      await expect(rows).toHaveCount(3);
      const dialog = page.getByRole('dialog');
      const adjust = main.getByRole('button', {
        name: t.adjustPhoto,
        exact: true,
      });
      const use = dialog.getByRole('button', { name: t.usePhoto });
      const uploads = await page.evaluateHandle(() => {
        const sent: { key: string; adjustment: { turns: number } }[] = [];
        const send = window.fetch.bind(window);
        window.fetch = (url, init) => {
          if (init?.body instanceof FormData)
            sent.push({
              key: String(init.body.get('uploadId')),
              adjustment: JSON.parse(String(init.body.get('adjustment'))),
            });
          return send(url, init);
        };
        return sent;
      });
      let saved: { id: string; url: string; alt: null } | undefined;
      const original = await sharp({
        create: { width: 1000, height: 800, channels: 3, background: 'white' },
      })
        .png()
        .toBuffer();
      const earlier = await sharp(original).rotate(90).png().toBuffer();
      await page.route(
        url =>
          !!saved &&
          (url.href === saved.url || url.searchParams.get('url') === saved.url),
        route => route.fulfill({ contentType: 'image/png', body: earlier })
      );
      let reads = 0;
      await page.route('**' + api + '/images', async route => {
        const [first] = await uploads.jsonValue();
        if (!saved) {
          saved = {
            id: 'prior',
            url: imageUrl.replace(
              'synthetic-bowl',
              first.key + '-' + crypto.randomUUID()
            ),
            alt: null,
          };
          return route.abort('failed');
        }
        return route.fulfill({
          json: { success: true, alreadySaved: true, images: [saved] },
        });
      });
      await page.route('**' + api + '/get', route => {
        reads++;
        return route.abort('failed');
      });
      await main.getByRole('checkbox', { name: t.reviewBeforeUpload }).check();
      await main.locator('input[type=file]').setInputFiles({
        name: 'side.png',
        mimeType: 'image/png',
        buffer: original,
      });
      await adjust.click();
      const left = dialog.getByRole('button', { name: t.turnLeft });
      const right = dialog.getByRole('button', { name: t.turnRight });
      await expect(left).toBeVisible();
      expect((await left.boundingBox())!.x).toBeLessThan(
        (await right.boundingBox())!.x
      );
      await right.click();
      await use.click();
      await expect(main.getByRole('alert')).toContainText(t.photoSaveFailed);
      expect(reads).toBe(1);
      await adjust.click();
      await dialog.getByRole('button', { name: t.resetPhoto }).click();
      await dialog.getByRole('radio', { name: t.squareCrop }).check();
      const canvas = dialog.locator('canvas');
      await canvas.scrollIntoViewIfNeeded();
      await expect(canvas).toBeInViewport({ ratio: 0.99 });
      const bounds = (await canvas.boundingBox())!;
      const point = (x: number, y: number) => ({
        x: bounds.x + x * bounds.width,
        y: bounds.y + y * bounds.height,
      });
      const start = point(0.5, 0.5);
      // Overshoot both limits: the square must stop at the bottom left.
      const end = point(0.08, 0.92);
      if (isMobile) {
        // Playwright's touchscreen helper supports taps only. Dispatch real
        // Chromium touches so the browser performs hit testing and capture.
        const client = await page.context().newCDPSession(page);
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [start],
        });
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [point(0.4, 0.6)],
        });
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [end],
        });
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
        await client.detach();
      } else {
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 5 });
        await page.mouse.up();
      }
      await expect(
        dialog.getByRole('slider', { name: t.cropLeft })
      ).toHaveValue('0');
      await expect(dialog.getByRole('slider', { name: t.cropTop })).toHaveValue(
        '160'
      );
      await use.click();
      await expect(rows).toHaveCount(4);
      await expect(rows.last().getByRole('alert')).toHaveText(t.earlierPhoto);
      await expect(rows.last().getByRole('img')).toHaveAttribute(
        'src',
        new RegExp(saved!.url.split('/').pop()!)
      );
      // Next's responsive srcset can change naturalWidth. Check the decoded
      // pixels to distinguish the saved portrait from the attempted square.
      const shown = rows.last().getByRole('img');
      await shown.scrollIntoViewIfNeeded();
      expect(
        await shown.evaluate(async node => {
          const image = node as HTMLImageElement;
          await image.decode();
          const bitmap = await createImageBitmap(image);
          const dimensions = [bitmap.width, bitmap.height];
          bitmap.close();
          return dimensions;
        })
      ).toEqual([800, 1000]);
      await expect(adjust).toHaveCount(0);
      const sent = await uploads.jsonValue();
      expect(sent).toHaveLength(2);
      expect(sent[0].key).toMatch(/^[a-f0-9-]{36}$/);
      expect(sent[0].adjustment).toEqual({
        turns: 1,
        crop: null,
        brightness: 100,
      });
      expect(sent[1]).toEqual({
        key: sent[0].key,
        adjustment: {
          turns: 0,
          crop: { left: 0, top: 160, size: 640 },
          brightness: 100,
        },
      });
    }
  );

  test(
    locale + ' a readable retry gets review and a slow upload preserves typing',
    async ({ scenario }) => {
      const page = await scenario.newPage();
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/new'
      );
      const main = page.getByRole('main');
      await expect(
        main.getByRole('button', { name: t.createProduct, exact: true })
      ).toBeEnabled();
      await page.evaluate(() => {
        const tried = new Set<string>();
        window.createImageBitmap = new Proxy(window.createImageBitmap, {
          apply(target, receiver, args) {
            const file = args[0];
            if (file instanceof File && !tried.has(file.name)) {
              tried.add(file.name);
              return Promise.reject(new Error('First read failed'));
            }
            return Reflect.apply(target, receiver, args);
          },
        });
      });
      const release = Promise.withResolvers<void>();
      const started = Promise.withResolvers<void>();
      let uploads = 0;
      await page.route('**/api/upload/image', async route => {
        uploads++;
        started.resolve();
        await release.promise;
        return route.fulfill({ json: { success: true, url: imageUrl } });
      });
      const choose = async (
        name: string,
        width: number,
        background: string
      ) => {
        await main.locator('input[type=file]').setInputFiles({
          name,
          mimeType: 'image/png',
          buffer: await sharp({
            create: { width, height: 600, channels: 3, background },
          })
            .png()
            .toBuffer(),
        });
        await expect(main.getByRole('alert')).toContainText(t.unreadablePhoto);
        await main.getByRole('button', { name: cart.retry }).click();
        await expect(main.getByRole('alert')).toHaveCount(0);
      };
      await choose('tiny.png', 600, 'black');
      await expect(main).toContainText(t.smallPhoto);
      await expect(main).toContainText(t.darkPhoto);
      await expect(
        main.getByRole('button', { name: t.useAnyway })
      ).toBeEnabled();
      await main.getByRole('button', { name: t.skipPhoto }).click();
      await main.getByRole('checkbox', { name: t.reviewBeforeUpload }).check();
      await choose('review.png', 900, 'white');
      const use = main.getByRole('button', { name: t.usePhoto });
      await expect(use).toBeEnabled();
      expect(uploads).toBe(0);
      await use.press('Enter');
      await started.promise;
      const title = main.getByLabel(t.productTitle, { exact: true });
      await title.focus();
      await page.keyboard.type('Handmade ');
      release.resolve();
      await expect(main.getByRole('listitem')).toHaveCount(1);
      await expect(use).toHaveCount(0);
      // Continue typing without refocusing, including after the next paint.
      await page.evaluate(
        () =>
          new Promise<void>(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      await page.keyboard.type('ceramic bowl');
      await expect(title).toBeFocused();
      await expect(title).toHaveValue('Handmade ceramic bowl');
      expect(uploads).toBe(1);
    }
  );

  test(
    locale + ' maker uses the keyboard to edit and persist an approved gallery',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/' + id + '/edit'
      );
      const main = page.getByRole('main');
      const rows = main.getByRole('listitem');
      await expect(main).toContainText(t.approvedChanges);
      await expect(main).toContainText(t.photoReview);
      await checkLayout(page, isMobile);
      // Commit one of each mutation, but drop its answer. The visible state
      // must come from the authenticated gallery read before continuing.
      const lost = new Set<string>();
      await page.route(
        '**/api/seller/products/' + id + '/images**',
        async route => {
          const request = route.request();
          const kind =
            request.method() === 'DELETE'
              ? 'remove'
              : request.url().endsWith('/images')
                ? 'order'
                : 'describe';
          if (lost.has(kind)) return route.fallback();
          const response = await route.fetch();
          expect(response.ok()).toBe(true);
          lost.add(kind);
          return route.abort('failed');
        }
      );
      const action = (index: number, name: string) =>
        rows.nth(index).getByRole('button', { name, exact: true });
      await action(0, t.moveLater).press('Enter');
      await expect(rows.nth(1).getByRole('heading')).toBeFocused();
      await expect(rows.nth(1)).toContainText('Synthetic cover');
      await action(1, t.moveEarlier).press('Space');
      await expect(rows.first()).toContainText('Synthetic cover');
      await expect(rows.first().getByRole('heading')).toBeFocused();
      await action(1, t.makeCover).press('Enter');
      await expect(rows.first()).toContainText('Synthetic detail');
      await expect(rows.first().getByRole('heading')).toBeFocused();
      const dialog = page.getByRole('dialog');
      await action(0, t.describePhoto).press('Enter');
      const alt = dialog.getByLabel(t.photoDescription);
      await alt.fill('https://example.invalid');
      await alt.press('Enter');
      await expect(dialog.getByRole('alert')).toHaveText(t.plainText);
      expect(lost.has('describe')).toBe(false);
      await alt.fill('Blue glaze');
      await alt.press('Enter');
      await expect(rows.first().getByRole('img')).toHaveAttribute(
        'alt',
        'Blue glaze'
      );
      await expect(rows.first().getByRole('heading')).toBeFocused();
      await action(1, t.removePhoto).press('Enter');
      await checkLayout(page, isMobile, '[role="dialog"]');
      await dialog.getByRole('button', { name: t.cancel }).press('Enter');
      await expect(action(1, t.removePhoto)).toBeFocused();
      for (const count of [2, 1]) {
        await action(1, t.removePhoto).press('Enter');
        await dialog
          .getByRole('button', { name: t.removePhoto })
          .press('Enter');
        await expect(rows).toHaveCount(count);
        await expect(rows.last().getByRole('heading')).toBeFocused();
      }
      expect([...lost]).toEqual(['order', 'describe', 'remove']);
      await expect(action(0, t.removePhoto)).toBeDisabled();
      const lastPhoto = await page.request.delete(
        '/api/seller/products/' + id + '/images/' + id + '-detail',
        {
          headers: { origin: new URL(page.url()).origin },
        }
      );
      expect(lastPhoto.status()).toBe(409);
      await reloadPage(page);
      await expect(rows).toHaveCount(1);
      await expect(rows.first().getByRole('img')).toHaveAttribute(
        'alt',
        'Blue glaze'
      );
      await expect(main).not.toContainText(t.approvedChanges);
    }
  );

  test(
    locale + ' a late first upload does not clear the second failure',
    async ({ scenario }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/' + id + '/edit'
      );
      const api = '/api/seller/products/' + id;
      const main = page.getByRole('main');
      const input = main.locator('input[type=file]');
      const file = {
        name: 'test.png',
        mimeType: 'image/png',
        buffer: await sharp({
          create: {
            width: 800,
            height: 600,
            channels: 3,
            background: '#286153',
          },
        })
          .png()
          .toBuffer(),
      };
      const ids = await page.evaluateHandle(() => {
        const sent: string[] = [];
        const send = window.fetch.bind(window);
        window.fetch = (url, init) => {
          if (init?.body instanceof FormData)
            sent.push(String(init.body.get('uploadId')));
          return send(url, init);
        };
        return sent;
      });
      let reads = 0;
      await page.route('**' + api + '/images', route => {
        if (route.request().method() === 'PATCH') return route.abort('failed');
        return reads === 0
          ? route.abort('failed')
          : route.fulfill({ status: 503 });
      });
      await page.route('**' + api + '/get', async route => {
        reads++;
        if (reads > 3) return route.abort('failed');
        const product = await (await route.fetch()).json();
        const sent = await ids.jsonValue();
        // Neither is visible on read one. Only the first has committed on
        // read two. The third read follows a retry of the second file.
        for (let i = 0; i < reads - 1; i++)
          product.images.push({
            id: 'committed-' + i,
            url: imageUrl.replace(
              'synthetic-bowl',
              sent[i] + '-' + crypto.randomUUID()
            ),
            alt: 'Recovered ' + i,
          });
        return route.fulfill({ json: product });
      });
      await input.setInputFiles([file, { ...file, name: 'second.png' }]);
      const retry = main.getByRole('button', { name: cart.retry });
      await expect(main.getByRole('listitem')).toHaveCount(4);
      await expect(main.getByRole('alert')).toContainText('second.png');
      await expect(main).not.toContainText('test.png');
      await expect(retry).toBeEnabled();
      await retry.click();
      await expect(main.getByRole('listitem')).toHaveCount(5);
      await expect(retry).toHaveCount(0);
      const [first, second, retried] = await ids.jsonValue();
      expect(first).not.toBe(second);
      expect(retried).toBe(second);

      // A failed re-read stops the queue but retains even the unsent file.
      await input.setInputFiles([file, { ...file, name: 'unsent.png' }]);
      await expect(retry).toHaveCount(2);
      await expect(main).toContainText('unsent.png');
      expect(await ids.jsonValue()).toHaveLength(4);
      await main.getByRole('button', { name: t.moveLater }).first().click();
      await expect(main).toContainText(t.photoUnknown);
      const skip = main.getByRole('button', { name: t.skipPhoto });
      await skip.first().click();
      await skip.click();
      await main.getByLabel(t.productStock).fill('7');
      const [saved] = await Promise.all([
        page.waitForResponse(
          response =>
            response.url().endsWith(api) &&
            response.request().method() === 'PUT'
        ),
        main
          .getByRole('button', { name: t.updateProduct, exact: true })
          .click(),
      ]);
      expect(saved.ok()).toBe(true);
      expect(saved.request().postDataJSON().stock).toBe(7);
      await expect(page).toHaveURL('/' + locale + '/seller/products');
    }
  );
}

test('waiting thumbnails share the inspection pass and editor turns reuse a bounded bitmap', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  const t = messages.fa.seller;
  await signIn(page, 'fa', 'seller', '/fa/seller/products/new');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('button', { name: t.createProduct, exact: true })
  ).toBeEnabled();
  await main.getByRole('checkbox', { name: t.reviewBeforeUpload }).check();
  const decodes = await page.evaluateHandle(() => {
    const bitmaps: ImageBitmap[] = [];
    window.createImageBitmap = new Proxy(window.createImageBitmap, {
      async apply(target, receiver, args) {
        const bitmap = await Reflect.apply(target, receiver, args);
        if (args[0] instanceof File) bitmaps.push(bitmap);
        return bitmap;
      },
    });
    return bitmaps;
  });
  const buffer = await sharp({
    create: { width: 1600, height: 1200, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer();
  await main.locator('input[type=file]').setInputFiles(
    Array.from({ length: 8 }, (_, i) => ({
      name: 'angle-' + i + '.png',
      mimeType: 'image/png',
      buffer,
    }))
  );
  const previews = main.locator('canvas');
  await expect(previews).toHaveCount(8);
  await expect
    .poll(() =>
      previews.evaluateAll(nodes =>
        nodes.map(node => (node as HTMLCanvasElement).width)
      )
    )
    .toEqual(Array(8).fill(160));
  const before = await decodes.evaluate(bitmaps => bitmaps.length);
  // At most the dimension check and inspection per input, all released.
  expect(before).toBeLessThanOrEqual(16);
  const openSizes = () =>
    decodes.evaluate(bitmaps =>
      bitmaps
        .filter(bitmap => bitmap.width > 0)
        .map(({ width, height }) => [width, height])
    );
  expect(await openSizes()).toEqual([]);
  const adjust = main
    .getByRole('button', { name: t.adjustPhoto, exact: true })
    .first();
  await adjust.click();
  const dialog = page.getByRole('dialog');
  await expect.poll(openSizes).toEqual([[1000, 750]]);
  for (const name of [
    t.turnRight,
    t.turnLeft,
    t.turnLeft,
    t.showOriginal,
    t.showChanges,
  ])
    await dialog.getByRole('button', { name, exact: true }).click();
  await expect(dialog.locator('canvas')).toHaveAttribute('width', '750');
  await dialog.getByRole('button', { name: t.cancel }).click();
  await expect(adjust).toBeFocused();
  await expect.poll(openSizes).toEqual([]);
  expect(await decodes.evaluate(bitmaps => bitmaps.length)).toBe(before + 1);
});

test('signing out aborts the active upload and stops the rest of the queue', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  await signIn(page, 'fa', 'seller', '/fa/seller/products/new');
  await expect(
    page.getByRole('button', { name: messages.fa.seller.createProduct })
  ).toBeEnabled();
  const events: string[] = [];
  await page.exposeFunction('uploadEvent', (event: string) =>
    events.push(event)
  );
  await page.evaluate(() => {
    const send = window.fetch.bind(window);
    const record = (
      window as unknown as { uploadEvent: (event: string) => void }
    ).uploadEvent;
    window.fetch = (url, init) => {
      if (url !== '/api/upload/image' || !(init?.body instanceof FormData))
        return send(url, init);
      record(String(init.body.get('expectedUserId')));
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          record('aborted');
          reject(new Error('aborted'));
        });
      });
    };
  });
  const buffer = await sharp({
    create: { width: 800, height: 600, channels: 3, background: '#286153' },
  })
    .png()
    .toBuffer();
  await page
    .locator('input[type=file]')
    .setInputFiles(
      ['a.png', 'b.png'].map(name => ({ name, mimeType: 'image/png', buffer }))
    );
  await expect.poll(() => events).toEqual(['kk_local_seller']);
  await page.context().clearCookies();
  await page.evaluate(() =>
    new BroadcastChannel('next-auth').postMessage({
      event: 'session',
      data: { trigger: 'signout' },
    })
  );
  await expect(page).toHaveURL(/\/fa\/auth\/login/);
  expect(events).toEqual(['kk_local_seller', 'aborted']);
});
