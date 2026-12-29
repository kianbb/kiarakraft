# Brief: Phase 2A/2B, design tokens and direction mock

Coordinator: Claude Code. Implementer: Codex. Read `docs/design/brief.md` first (direction "Turquoise and saffron"), then `docs/redesign-plan.md` Phase 2. One concern: the visual foundation and a mock for the owner's review. Do not restyle existing production pages yet.

## Do

1. **Tokens** in `app/globals.css` (Tailwind 4 `@theme`): colour (paper background, ink text, turquoise primary taken from the logo's teal, saffron accent from the logo's gold, clay secondary surface, success, warning, danger, plus a dark-on-light focus ring), type scale, spacing, radius, shadow and motion durations. Keep the existing token names working so current pages do not break; add the new ones alongside and map the old `--primary` to the new turquoise only if every existing usage still passes AA contrast. Measure contrast for every text and control pairing and record the ratios in `docs/design/tokens.md`.
2. **Type**: Vazirmatn for Persian with a larger line height than Latin, a Latin companion (keep Inter unless another fits the brief clearly better), body at least 16 px on phones, Persian digits in Persian text. Fonts through `next/font`, self-hosted, no layout shift.
3. **Components** in `components/ui/` following the existing shadcn-style files, updated to the tokens and logical CSS properties (`ms-`, `me-`, `ps-`, `pe-`, `start`, `end`): button, input, select, badge, card, product card (mostly image), price (toman, Persian grouping), maker card, craft-facts list, empty state, skeleton. Reuse what exists; add only what is missing.
4. **Mock pages**, not linked anywhere, at `/[locale]/dev/design/product`, `/[locale]/dev/design/home` and `/[locale]/dev/design/seller`, using synthetic content and the existing synthetic product image only (no stock or generated imagery): a product page (gallery, title, price with delivery, maker card, craft facts, terms, add to cart), a home page (a few strong entry points, then products), and a seller dashboard. Guard the `dev` routes so they return 404 unless the guarded local launcher or a non-production mode is running.
5. **Components page** at `/[locale]/dev/components` showing every component in both directions.
6. Add the mock and components pages to `npm run test:e2e:screens` so Claude gets screenshots of all of them in both locales at 390 and 1280 px.

## Do not

Change production page layouts, data, APIs or locale wording beyond what the mocks need (add new keys to both locale files), add dependencies other than a font if truly needed, or use images other than the existing synthetic fixture.

## Checks

`npm run verify`, `npm run build:local:test` (delete `.next` first if Turbopack cannot bind a port). Do not start the app or run Playwright; Claude will. Leave changes uncommitted. Write `HANDOFF.md`: tokens and contrast table, components changed or added, mock routes, how the dev guard works, and anything you were unsure about in the brief.
