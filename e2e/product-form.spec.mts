import sharp from 'sharp';
import { checkLayout } from './layout.mjs';
import {
  expect,
  imageUrl,
  locales,
  messages,
  signIn,
  test,
} from './support.mjs';

for (const locale of locales) {
  const { seller: t, categories, cart } = messages[locale];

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
      const small = await sharp(large).resize(100).png().toBuffer();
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
      let saves = 0;
      await page.route('**/api/seller/products', route => {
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
      await expect(gallery).toHaveCount(3);
      await checkLayout(page, isMobile);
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
      await action(1, t.makeCover).press('Enter');
      await expect(rows.first()).toContainText('Synthetic detail');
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
      await page.reload();
      await expect(rows).toHaveCount(1);
      await expect(rows.first().getByRole('img')).toHaveAttribute(
        'alt',
        'Blue glaze'
      );
      await expect(main).not.toContainText(t.approvedChanges);
    }
  );

  test(
    locale + ' edit upload checks the saved photos before retrying',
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
          create: { width: 10, height: 10, channels: 3, background: '#286153' },
        })
          .png()
          .toBuffer(),
      };
      let uploads = 0;
      let reads = 0;
      await page.route('**' + api + '/images', route => {
        uploads++;
        return uploads === 1
          ? route.abort('failed')
          : route.fulfill({ status: 503 });
      });
      await page.route('**' + api + '/get', async route => {
        reads++;
        if (reads === 3) return route.abort('failed');
        const product = await (await route.fetch()).json();
        product.images.push({
          id: 'committed',
          url: imageUrl,
          alt: 'Recovered',
        });
        return route.fulfill({ json: product });
      });
      await input.setInputFiles(file);
      await expect(main.getByRole('img', { name: 'Recovered' })).toBeVisible();
      const retry = main.getByRole('button', { name: cart.retry });
      await expect(retry).toHaveCount(0);
      await expect(main.getByRole('listitem')).toHaveCount(4);
      await input.setInputFiles({ ...file, name: 'second.png' });
      await expect(retry).toBeEnabled();
      await retry.click();
      await expect(main.getByRole('alert')).toHaveText(t.photoUnknown);
      await expect(retry).toHaveCount(0);
      await expect(input).toBeDisabled();
      expect([uploads, reads]).toEqual([3, 3]);
    }
  );
}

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
    create: { width: 8, height: 8, channels: 3, background: '#286153' },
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
