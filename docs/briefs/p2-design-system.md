# Phase 2B: apply the approved look to the live site shell

The owner approved the "proposed look" on 30 December 2026: an evolution of the original site, not the beige preview built earlier on this branch. The exact reference is `.local/reference/approved-look.html` (body `data-v="new"`). Take colours, proportions and the header and footer from it. Ignore its preview bar and its sample shop names.

## Goal

The real site, in Persian first, looks finished and familiar: white background, the KK logo, teal and gold, clear type.

## Scope

1. **Tokens, applied to the whole site.** Replace the opt-in preview palette. White page background; soft surface `#f4f8f7`; ink `#17211f`; muted text `#5d6966`; divider `#e3e8e6`; primary `#007a75`, hover `#00605c`; gold accent `#d7a11c` with ink text only; 14 px card corners. Map the existing shadcn variables (`--primary`, `--background` and so on) to these values so every current page changes at once. Remove `data-design` and the `design:` variant; components have one look.
2. **Base components** already changed on this branch (button, input, select, badge, card, price, skeleton, empty state): keep what still fits, with 44 px minimum touch targets.
3. **Header and footer** on every public page, as in the reference: KK logo from `public/kk-logo-original.png` (make a small optimised file; keep the original), name in Persian on `/fa` and English on `/en`, search, cart with count, sign-in, "become a seller", and a working phone menu. Keep every existing link and behaviour. Fix the missing gap between logo and first link, and the English footer address on Persian pages.
4. **Remove** the preview mock pages (`dev/design/home`, `product`, `seller`) and their fixture and strings. Keep the components page at `/[locale]/dev/components`, still blocked outside local builds. This also removes the broken `@/e2e/fixtures/synthetic-bowl.png` import that fails CI.
5. Update `docs/design/brief.md` (visual direction) and `docs/design/tokens.md` (values and measured contrast) to match.

## Out of bounds

Home page sections, product page layout, cart, checkout and seller screens: they only pick up the new tokens here and are rebuilt in later tasks. No new dependencies. No database changes. Do not invent claims, reviews or statistics.

## Acceptance

- Persian and English, 390 and 1280 px: no horizontal overflow, no clipped text, correct direction, Persian digits in Persian.
- WCAG 2.2 AA contrast for text and controls, visible focus, reduced motion respected.
- Existing browser-test selectors keep working, or are updated with the same meaning.
- `npm run verify` passes. Claude runs the browser suite and screenshots.
- About 20 files net against `main`. If it grows past 25, stop and say how to split it.

Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
