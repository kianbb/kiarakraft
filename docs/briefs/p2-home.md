# Phase 2C: home page

Rebuild `/[locale]` to match `.local/reference/approved-look.html` (body `data-v="new"`, home view). The header, footer and tokens are already done on this branch; reuse them. The owner's words: close to the previous look, finished, clear images.

## Scope

1. **Hero**: heading, one line, two buttons (explore, become a seller) and one large photo. Wording from the reference, natural Persian first, English equivalent. Use `.local/reference/categories/ceramics.webp`-quality local artwork for the photo until the owner supplies one: no remote hero, so remove the Unsplash hero, its preload and `HERO_IMAGE` if nothing else uses it.
2. **Categories**: the five categories always show, in a fixed order, as large square pictures with names, linking to the existing category filter. Bundle the owner's artwork from `.local/reference/categories/*.webp` in `public/categories/` and point `lib/assets.ts` at it, so pictures work in tests, staging and offline. Five columns on desktop; on phones a sideways list that shows part of the next item.
3. **Featured products**: the existing query and publication rules, in the shared `ProductCard`. Update the card to the reference: square photo, maker, title, price, 44 px cart button; two columns on phones; long names and prices never clip or overlap. A clean empty state when there are no products. Never invent products, ratings or numbers.
4. **Trust strip**: three short points from the reference, but only claims the current code supports. Check the shipping and 30-day return behaviour in the code; leave out what is not true.
5. The page stays a Server Component where it can. Give images correct `sizes`; only the hero loads eagerly.

## Out of bounds

Explore, product, cart, checkout and seller pages, apart from what they get from the shared card. No new dependencies or database changes.

## Acceptance

Persian and English at 360, 390 and 1280 px: no overflow, no broken image, right direction, Persian digits. WCAG 2.2 AA. Existing browser-test meaning is kept; update selectors where the design changed. Add a test that the five category pictures load. At most about 15 files.

Browser tests are running on this machine: run only typecheck, eslint, prettier and `npm test`, one at a time; no builds. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
