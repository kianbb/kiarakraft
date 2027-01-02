import { randomBytes } from 'node:crypto';
import { type Page } from '@playwright/test';
import { checkLayout } from './layout.mjs';
import {
  expect,
  locales,
  messages,
  openPage,
  seededBowl,
  test,
  reloadPage,
} from './support.mjs';

for (const locale of locales) {
  const t = messages[locale].auth;
  for (const [route, title] of [
    ['/sell', messages[locale].sell.title],
    ['/auth/register?role=seller', t.register],
    ['/auth/login', t.login],
    ['/forgot-password', t.forgotPassword],
    ['/reset-password?token=synthetic', t.resetPassword],
  ]) {
    test(`${locale} ${route} account page layout`, async ({
      scenario,
      isMobile,
    }) => {
      const page = await scenario.newPage();
      const main = page.getByRole('main');
      if (route.startsWith('/reset-password')) {
        // Render the valid form without sending email or changing an account.
        await page.route('**/api/auth/reset-password?token=synthetic', route =>
          route.fulfill({
            json: { valid: true, email: scenario.sellerEmail },
          })
        );
      }
      await openPage(page, locale, route);
      await expect(
        main.getByRole('heading', { level: 1, name: title })
      ).toBeVisible();
      if (route === '/auth/login')
        await expect(main.getByText(t.cartLogin)).toHaveCount(0);
      if (route !== '/sell') {
        await expect(main.locator('button[type=submit]')).toBeEnabled();
        await expect(main.locator('form')).toHaveAttribute('method', 'post');
      }
      if (route.startsWith('/reset-password')) {
        await expect(
          main.getByLabel(t.newPassword, { exact: true })
        ).toBeVisible();
        await expect(page).toHaveURL(`/${locale}/reset-password`);
        await expect(page.locator('a[href*="token="]')).toHaveCount(0);
      }
      await checkLayout(page, isMobile);
    });
  }
}

async function fillBuyer(page: Page, email: string) {
  const t = messages.fa.auth;
  const form = page.getByRole('main').locator('form');
  await form.getByLabel(t.name, { exact: true }).fill('خریدار آزمایشی');
  await form.getByLabel(t.email, { exact: true }).fill(email);
  const password = randomBytes(16).toString('base64url') + 'Aa7!';
  try {
    await form.getByLabel(t.password, { exact: true }).fill(password);
    await form.getByLabel(t.confirmPassword, { exact: true }).fill(password);
  } catch {
    throw new Error('Could not fill synthetic passwords.');
  }
  await form.getByRole('button', { name: t.register }).click();
}

test('buyer returns to the product after registration', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  const product = `/fa/product/${seededBowl}`;
  const callback = '?callbackUrl=' + encodeURIComponent(product);
  const main = page.getByRole('main');
  await openPage(page, 'fa', '/auth/login' + callback);
  await main
    .getByRole('link', { name: messages.fa.auth.register, exact: true })
    .click();
  await expect(page).toHaveURL('/fa/auth/register' + callback);
  await expect(
    main.getByRole('link', { name: messages.fa.auth.login, exact: true })
  ).toHaveAttribute('href', '/fa/auth/login' + callback);
  await fillBuyer(page, scenario.sellerEmail);
  await expect(page).toHaveURL(product);
  await openPage(page, 'fa', '/sell');
  await expect(main.getByText(messages.fa.sell.separateAccount)).toBeVisible();
});

test('wrong password keeps the email', async ({ scenario }) => {
  const page = await scenario.newPage();
  const t = messages.en.auth;
  await openPage(page, 'en', '/auth/login');
  const main = page.getByRole('main');
  const email = main.getByLabel(t.email, { exact: true });
  await email.fill('buyer@kiarakraft.invalid');
  await main.getByLabel(t.password, { exact: true }).fill('incorrect');
  await main.getByRole('button', { name: t.login, exact: true }).click();
  await expect(main.getByRole('alert')).toHaveText(t.invalidCredentials);
  await expect(email).toHaveValue('buyer@kiarakraft.invalid');
});

test('a lost registration response leaves the details and offers sign-in', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  const t = messages.fa.auth;
  await page.route('**/api/auth/register', route =>
    route.abort('connectionreset')
  );
  await openPage(page, 'fa', '/auth/register');
  await fillBuyer(page, scenario.sellerEmail);
  const main = page.getByRole('main');
  const notice = main.getByRole('alert');
  await expect(notice).toContainText(t.uncertain);
  await expect(notice.getByRole('link', { name: t.login })).toHaveAttribute(
    'href',
    '/fa/auth/login'
  );
  await expect(main.getByLabel(t.email, { exact: true })).toHaveValue(
    scenario.sellerEmail
  );
});

test('seller fields follow the selected role and focus the first error', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  const t = messages.fa.auth;
  await openPage(page, 'fa', '/auth/register');
  const main = page.getByRole('main');
  const submit = main.getByRole('button', { name: t.register, exact: true });
  const email = main.getByLabel(t.email, { exact: true });
  await main.getByLabel(t.name, { exact: true }).fill('نام آزمایشی');
  await main.getByRole('radio', { name: t.seller }).check();
  await submit.click();
  await expect(email).toBeFocused();
  await expect(main.getByText(t.shopNameRequired)).toBeVisible();
  await expect(main.getByText(t.displayNameRequired)).toBeVisible();
  await email.fill(scenario.sellerEmail);
  await submit.click();
  await expect(main.getByLabel(t.shopName, { exact: true })).toBeFocused();
  const toggle = main.getByRole('checkbox', { name: t.showPassword });
  await toggle.check();
  await expect(main.getByLabel(t.password, { exact: true })).toHaveAttribute(
    'type',
    'text'
  );
  await expect(
    main.getByLabel(t.confirmPassword, { exact: true })
  ).toHaveAttribute('type', 'text');
});

async function fillReset(page: Page) {
  const t = messages.fa.auth;
  const main = page.getByRole('main');
  const password = randomBytes(18).toString('base64url') + 'Aa7!';
  try {
    await main.getByLabel(t.newPassword, { exact: true }).fill(password);
    await main.getByLabel(t.confirmNewPassword, { exact: true }).fill(password);
  } catch {
    throw new Error('Could not fill synthetic reset fields.');
  }
  return main.getByRole('button', { name: t.resetPassword, exact: true });
}

test('reset survives a reload, failed check and language change in this tab', async ({
  scenario,
  isMobile,
}) => {
  const page = await scenario.newPage();
  const main = page.getByRole('main');
  const t = messages.fa.auth;
  const tokenPath = '/reset-password?token=synthetic';
  let unavailable = false;
  await page.route('**/api/auth' + tokenPath, route =>
    route.fulfill(
      unavailable
        ? { status: 503, json: { valid: false } }
        : { json: { valid: true, email: scenario.sellerEmail } }
    )
  );
  await openPage(page, 'fa', tokenPath);
  await expect(main.getByLabel(t.newPassword, { exact: true })).toBeVisible();
  await expect(page).toHaveURL('/fa/reset-password');
  unavailable = true;
  await reloadPage(page);
  await expect(main.getByRole('alert')).toHaveText(t.checkFailed);
  unavailable = false;
  await reloadPage(page);
  await expect(main.getByLabel(t.newPassword, { exact: true })).toBeVisible();
  const nav = page.locator('[data-site-navbar]');
  if (isMobile)
    await nav
      .getByRole('button', { name: messages.fa.navigation.toggleMenu })
      .click();
  await nav
    .getByRole('combobox', { name: messages.fa.common.language })
    .selectOption('en');
  await expect(page).toHaveURL('/en/reset-password');
  await expect(
    main.getByLabel(messages.en.auth.newPassword, { exact: true })
  ).toBeVisible();
  await expect(page.locator('a[href*="token="]')).toHaveCount(0);

  // A fresh email link replaces the first one. Success clears the tab's copy.
  await page.route('**/api/auth/reset-password?token=second', route =>
    route.fulfill({ json: { valid: true, email: 'second@example.invalid' } })
  );
  await openPage(page, 'fa', '/reset-password?token=second');
  await reloadPage(page);
  await expect(main.getByText('second@example.invalid')).toBeVisible();
  await page.route('**/api/auth/reset-password', route =>
    route.fulfill({ json: { success: true } })
  );
  await (await fillReset(page)).click();
  await expect(main.getByRole('status')).toHaveText(t.passwordResetSuccess);
  await reloadPage(page);
  await expect(main.getByRole('alert')).toHaveText(t.invalidTokenDescription);
});

for (const loss of ['disconnect', 'server error']) {
  test(`reset ${loss} and an invalid retry keep the sign-in option`, async ({
    scenario,
  }) => {
    const page = await scenario.newPage();
    const t = messages.fa.auth;
    const main = page.getByRole('main');
    await page.route('**/api/auth/reset-password?token=synthetic', route =>
      route.fulfill({ json: { valid: true, email: scenario.sellerEmail } })
    );
    let attempts = 0;
    await page.route('**/api/auth/reset-password', route => {
      if (++attempts === 1)
        return loss === 'disconnect'
          ? route.abort('connectionreset')
          : route.fulfill({ status: 500, json: { error: 'Server error' } });
      return route.fulfill({ status: 400, json: { valid: false } });
    });
    await openPage(page, 'fa', '/reset-password?token=synthetic');
    const submit = await fillReset(page);
    await submit.click();
    const login = main.getByRole('link', { name: t.signInNewPassword });
    await expect(main.getByRole('alert')).toContainText(t.resetUncertain);
    await expect(login).toHaveAttribute('href', '/fa/auth/login');
    await submit.click();
    await expect(main.getByRole('alert')).toHaveText(t.resetMayHaveWorked);
    await expect(login).toHaveAttribute('href', '/fa/auth/login');
    await expect(
      main.getByRole('link', { name: t.requestNewResetLink })
    ).toHaveAttribute('href', '/fa/forgot-password');
    await reloadPage(page);
    await expect(main.getByRole('alert')).toHaveText(t.invalidTokenDescription);
  });
}

test('a failed session read after successful credentials still goes home', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  const main = page.getByRole('main');
  const t = messages.en.auth;
  await openPage(page, 'en', '/auth/login');
  await page.route('**/api/auth/callback/credentials', route =>
    route.fulfill({ json: { url: new URL('/en', page.url()).href } })
  );
  await page.route('**/api/auth/session', route =>
    route.abort('connectionreset')
  );
  await main.getByLabel(t.email, { exact: true }).fill(scenario.sellerEmail);
  await main.getByLabel(t.password, { exact: true }).fill('synthetic');
  await main.getByRole('button', { name: t.login, exact: true }).click();
  await expect(page).toHaveURL('/en');
});

test('connection lost after registration leaves a focused confirmation and a safe login link', async ({
  scenario,
}) => {
  const page = await scenario.newPage();
  const callback = '?callbackUrl=' + encodeURIComponent('/fa/cart');
  const t = messages.fa.auth;
  await page.route('**/api/auth/callback/credentials', route =>
    route.abort('connectionreset')
  );
  await openPage(page, 'fa', '/auth/register' + callback);
  await fillBuyer(page, scenario.sellerEmail);
  const main = page.getByRole('main');
  await expect(main.getByText(t.accountReady)).toBeFocused();
  await expect(page).toHaveURL('/fa/auth/register' + callback);
  await expect(main.locator('form')).toHaveCount(0);
  await expect(
    main.getByRole('link', { name: t.login, exact: true })
  ).toHaveAttribute('href', '/fa/auth/login' + callback);
});
