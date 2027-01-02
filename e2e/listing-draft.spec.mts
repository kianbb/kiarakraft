import { checkLayout } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  signIn,
  test,
  reloadPage,
} from './support.mjs';

const endpoint = '**/api/seller/listing-draft';
const suggestion = {
  draftId: 'synthetic-draft',
  fields: {
    title: 'کاسه آبی',
    description: 'کاسه سفالی آبی با لعاب روشن و لبه‌ای باریک.',
    material: 'سفال',
    category: 'woodwork',
    tags: 'سفال، کاسه',
  },
  photoTips: ['از لبهٔ کاسه هم عکس بگیرید.'],
};

for (const locale of locales) {
  const { seller, productFacts, categories } = messages[locale];
  const t = seller.draft;

  test(
    locale + ' maker chooses, restores and edits a draft field',
    async ({ scenario, isMobile }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      const editPath = '/' + locale + '/seller/products/' + id + '/edit';
      const off = page.waitForResponse(endpoint);
      await signIn(page, locale, 'seller', editPath);
      expect(await (await off).json()).toEqual({ enabled: false });
      const ask = page.getByRole('button', { name: t.ask, exact: true });
      await expect(ask).toHaveCount(0);

      let requests = 0;
      const release = Promise.withResolvers<void>();
      await page.route(endpoint, async route => {
        const request = route.request();
        if (request.method() === 'GET')
          return route.fulfill({ json: { enabled: true } });
        requests++;
        expect(request.postDataJSON()).toEqual({
          expectedUserId: 'kk_local_seller',
          productId: id,
          name: scenario.title,
          description: 'Synthetic bowl.\nSecond description line.',
          photos: ['/categories/ceramics.webp', '/categories/woodwork.webp'],
        });
        await release.promise;
        return route.fulfill({ json: suggestion });
      });
      await reloadPage(page);
      const main = page.getByRole('main');
      const panel = main.getByRole('region', { name: t.heading });
      const description = main.getByLabel(seller.productDescription, {
        exact: true,
      });
      const material = main.getByLabel(productFacts.material, { exact: true });
      const tags = main.getByLabel(seller.productTags, { exact: true });
      await expect(panel).toContainText(t.disclosure);
      const original = await description.inputValue();
      await description.fill('کاسه سفالی ۰۹۱۲ ۳۴۵ ۶۷۸۹');
      await ask.press('Enter');
      await expect(panel).toContainText(t.contact);
      expect(requests).toBe(0);
      await description.fill(original);
      await ask.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await expect(panel.getByRole('status')).toHaveText(t.waiting);
      const typed = '  نوشتهٔ من\nسطر دوم  ';
      await description.fill(typed);
      await material.fill('گِل');
      release.resolve();
      await expect(panel).toContainText(t.ready);
      await expect(panel).toContainText(t.earlier);
      await expect(panel).toContainText(suggestion.photoTips[0]);
      await expect(description).toHaveValue(typed);
      await expect(material).toHaveValue('گِل');
      await expect(tags).toHaveValue('');
      expect(requests).toBe(1);
      await checkLayout(page, isMobile);

      const action = (verb: string, field: string) =>
        panel.getByRole('button', { name: verb + ' ' + field, exact: true });
      await action(t.use, seller.productDescription).press('Enter');
      await expect(description).toHaveValue(suggestion.fields.description);
      await action(t.undo, seller.productDescription).press('Space');
      await expect(description).toHaveValue(typed);
      if (locale === 'fa') {
        await action(t.use, seller.productTags).press('Enter');
        await expect(tags).toHaveValue(suggestion.fields.tags);
        await action(t.undo, seller.productTags).press('Enter');
      } else {
        await expect(panel).not.toContainText(suggestion.fields.tags);
        await expect(action(t.use, seller.productTags)).toHaveCount(0);
      }
      await expect(tags).toHaveValue('');
      await action(t.use, seller.category).press('Enter');
      await expect(
        main.getByRole('radio', { name: categories.woodwork })
      ).toBeChecked();
      await action(t.undo, seller.category).press('Enter');
      // The same words in the form and the suggestion leave nothing to decide.
      await expect(action(t.use, productFacts.material)).toHaveCount(1);
      await material.fill(suggestion.fields.material);
      await expect(action(t.use, productFacts.material)).toHaveCount(0);
      await material.fill('گِل');
      await action(t.use, seller.productDescription).press('Enter');
      const chosen = suggestion.fields.description + ' قطر ۲۰ سانتی‌متر.';
      await description.fill(chosen);
      const saving = page.waitForRequest(
        request =>
          request.method() === 'PUT' &&
          request.url().endsWith('/api/seller/products/' + id)
      );
      await main
        .getByRole('button', { name: seller.updateProduct, exact: true })
        .press('Enter');
      const body = (await saving).postDataJSON();
      expect(body.draftId).toBe(suggestion.draftId);
      expect(body.tagLocale).toBe(locale);
      expect(body.draftActions).toEqual({
        description: 'use',
        category: 'undo',
        ...(locale === 'fa' && { tags: 'undo' }),
      });
      await expect(page).toHaveURL('/' + locale + '/seller/products');
      await page.goto(editPath);
      await expect(description).toHaveValue(chosen);
      await expect(
        main.getByLabel(seller.productTitle, { exact: true })
      ).toHaveValue(scenario.title);
      await expect(material).toHaveValue('گِل');
      await expect(tags).toHaveValue('');
      await expect(
        main.getByRole('radio', { name: categories.ceramics })
      ).toBeChecked();
      expect(requests).toBe(1);
    }
  );

  test(
    locale + ' maker can recover edits and original text across drafts',
    async ({ scenario }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      const original = '  متن اولیهٔ من\nسطر دوم  ';
      const edited = suggestion.fields.description + '  قطر ۲۰ سانتی‌متر. ';
      const second = 'پیشنهاد دوم برای توضیحات کاسه.';
      const requests: string[] = [];
      await page.route(endpoint, async route => {
        const request = route.request();
        if (request.method() === 'GET')
          return route.fulfill({ json: { enabled: true } });
        requests.push(request.postDataJSON().description);
        return route.fulfill({
          json:
            requests.length === 1
              ? suggestion
              : {
                  draftId: 'second-draft',
                  fields: { description: second },
                  photoTips: [],
                },
        });
      });
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/' + id + '/edit'
      );
      const panel = page.getByRole('region', { name: t.heading });
      const ask = panel.getByRole('button', { name: t.ask, exact: true });
      const description = page.getByLabel(seller.productDescription, {
        exact: true,
      });
      const material = page.getByLabel(productFacts.material, { exact: true });
      const action = (verb: string, field: string) =>
        panel
          .getByRole('button', { name: verb + ' ' + field, exact: true })
          .press('Enter');
      await description.fill(original);
      await material.fill('گل رس');
      await ask.press('Enter');
      await action(t.use, seller.productDescription);
      await description.fill(edited);
      await action(t.undo, seller.productDescription);
      await expect(description).toHaveValue(original);
      await action(t.use, seller.productDescription);
      await expect(description).toHaveValue(edited);
      await action(t.use, productFacts.material);
      await ask.press('Enter');
      await expect(panel).toContainText(second);
      expect(requests).toEqual([original, edited]);
      await expect(description).toHaveValue(edited);
      await expect(material).toHaveValue(suggestion.fields.material);
      // The second draft has no material suggestion.
      await action(t.undo, productFacts.material);
      await expect(material).toHaveValue('گل رس');
      await action(t.use, seller.productDescription);
      await expect(description).toHaveValue(second);
      await action(t.undo, seller.productDescription);
      await expect(description).toHaveValue(original);
      const saving = page.waitForRequest(
        request =>
          request.method() === 'PUT' &&
          request.url().endsWith('/api/seller/products/' + id)
      );
      await page
        .getByRole('button', { name: seller.updateProduct, exact: true })
        .press('Enter');
      expect((await saving).postDataJSON().draftActions).toEqual({
        description: 'undo',
      });
      await expect(page).toHaveURL('/' + locale + '/seller/products');
    }
  );

  test(
    locale + ' maker can cancel and retry a failed draft with text only',
    async ({ scenario }) => {
      const page = await scenario.newPage();
      const id = await scenario.addBowlListing(3);
      const cancelled = Promise.withResolvers<void>();
      let requests = 0;
      await page.route(endpoint, async route => {
        if (route.request().method() === 'GET')
          return route.fulfill({ json: { enabled: true } });
        switch (++requests) {
          case 1:
            await cancelled.promise;
            return route.fulfill({ json: suggestion });
          case 2:
            return route.fulfill({ status: 503, json: { error: 'private' } });
          case 3:
            return route.abort('internetdisconnected');
          case 4:
            return route.fulfill({
              status: 422,
              json: { error: 'PHOTO_UNAVAILABLE' },
            });
          default:
            expect(route.request().postDataJSON().photos).toEqual([]);
            return route.fulfill({ json: suggestion });
        }
      });
      await signIn(
        page,
        locale,
        'seller',
        '/' + locale + '/seller/products/' + id + '/edit'
      );
      const panel = page.getByRole('region', { name: t.heading });
      const ask = panel.getByRole('button', { name: t.ask });
      const description = page.getByLabel(seller.productDescription, {
        exact: true,
      });
      const text = 'این نوشتهٔ من است';
      await description.fill(text);
      await ask.press('Enter');
      await expect.poll(() => requests).toBe(1);
      await panel.getByRole('button', { name: t.cancel }).press('Enter');
      cancelled.resolve();
      await expect(panel).toContainText(t.cancelled);
      await expect(ask).toBeFocused();
      for (const message of [t.failed, t.offline, t.photoError]) {
        await ask.press('Enter');
        await expect(panel).toContainText(message);
        await expect(panel).not.toContainText('private');
        await expect(description).toHaveValue(text);
      }
      await panel.getByRole('button', { name: t.textOnly }).press('Enter');
      await expect(panel).toContainText(t.ready);
      await expect(description).toHaveValue(text);
      expect(requests).toBe(5);
    }
  );
}
