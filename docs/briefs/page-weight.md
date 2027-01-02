# Page weight

Public pages should send less to the phone. Nothing a visitor sees or can do may change.

## Measured on b5b4f29 (local build, gzip)

- First-load JavaScript: 246 KB shared by every page, 246 to 260 KB on public pages, 299 KB on login.
- The target is now 200 KB instead of 150. The first estimate of 170 KB for React and Next.js was wrong, because it included parts of Sentry. Measured afterwards, their three main files take about 125 KB.
- HTML is 36 to 41 KB, because every page carries all texts of the site (20 to 23 KB), including seller, operator and legal texts.

## Work

1. **Dialogs only where they are used.** `Navbar` and `LanguageSwitcher` import `requestNavigation` from `components/useUnsavedChanges.tsx`, which imports the Radix dialog, so every page loads it. Put the navigation guard in its own small module without UI imports. Forms with unsaved changes keep the same dialog and behaviour.
   Check for other shared imports of the same kind: nothing loaded by `app/[locale]/layout.tsx`, the header or the footer may import `ui/dialog`, `ui/select` or `zod`.
2. **Email rule without the full zod library in the browser.** The account and contact forms import `emailSchema` from `lib/validation.ts`. Keep one rule for browser and server, and make the browser version small (for example `zod/mini` in its own file, used by both sides). The same addresses must be accepted and refused as today. Prove it with a table test that includes trimming, 254 and 255 characters, double dots and Persian letters.
3. **Texts only where they are used.** The root layout passes all messages to the browser. Pass only the groups that client components on public pages need, and add the rest in nested layouts for the areas that need them (seller, admin, checkout, account and so on). Server components keep reading every text on the server.
   A missing group shows "[Missing: ...]" to the visitor, so add a unit test that follows the imports of each page and its layouts, collects the groups used by client components, including computed names such as `useTranslations(kind)`, and fails when a page does not provide one. Error and not-found pages count too. Move no texts between groups.
4. **Keep it that way.** Add a check to `npm run test:application` that loads the public pages from the built site, adds up the gzip size of their first-load scripts (ignore `nomodule`), and fails above the limit. Cover home, explore, product, shop, sell, help, contact, login and cart in Persian. Put the limits in one place. Claude sets the final numbers after measuring; start with 215 KB, and 225 KB for login.

## Added after the first round

5. **Sentry after the page is ready.** It added 39 KB to every page, even without a DSN. It now loads when the page has loaded and the browser is idle. Up to 10 earlier errors are kept and reported then. The trace of the first page load is lost. Without a DSN nothing is downloaded.

## Limits

- No new dependency, no visual change, no change to texts, routes, tests' meaning or the order of providers.
- Do not delay hydration of the header, the cart button or forms, and do not load dialogs only after a click unless the dialog still opens on the first click and keeps focus handling.
- Leave toasts, next-intl's formatter, fonts and pictures for later. Report any other large shared import you find; do not change it.
- Codex cannot run the database, a browser or the built site here. Run typecheck, lint, Prettier and unit tests, and list what is unchecked.

## Done when

- First-load JavaScript is at most 200 KB on public pages, or the remaining parts are listed with their sizes.
- The HTML of public pages no longer contains seller, operator or legal texts that the page does not show.
- All existing checks pass, and the two new checks fail on the old code.
