# Design brief

Version 1, 29 December 2026. Author: Claude Code. The owner can veto the direction (plan decision D8).

## What Kiara Kraft should feel like

A calm, well-lit shop of real handmade work, where the objects and the people who make them come first. It should feel trustworthy and unhurried, closer to a good museum shop or a maker's studio than to a discount marketplace. Persian is the native language of the interface, not a translation of an English one.

## Who it is for

- **Buyers** browsing on a phone, often in Persian, who want to know what a piece is, who made it, how it was made, what it costs with delivery, and that they can return it.
- **Artisans** listing work from a phone, many without design or retail experience. Their screens must be simple, forgiving and encouraging.
- **The operator**, reviewing listings and handling orders quickly. Their screens are dense, clear and functional.

## What builds trust here

- Real photos first, large and clean; the seller's original photos are the hero, never AI imagery.
- The maker: name, city or region, craft, a short story and a face or workshop photo when they provide one.
- The craft: technique, material, region and care, shown as clear facts.
- Plain terms: price in toman with delivery cost, return window, and who to contact.
- Restraint: no fake urgency, countdowns, inflated discounts or invented ratings.

## Visual direction: "Turquoise and saffron"

Derived from the existing logo (teal and saffron gold) and from Iranian craft: the turquoise of tilework, the saffron of Isfahan bazaars, warm unbleached paper and clay.

- **Colour.** A warm off-white background (paper), deep ink text, turquoise as the primary action colour, saffron gold as a sparing accent (badges, highlights, the "handmade" mark), and a muted clay tone for secondary surfaces. Product photos carry the colour; the interface stays quiet. All text and controls meet WCAG 2.2 AA contrast.
- **Type.** Vazirmatn for Persian, with generous line height (Persian needs more than Latin) and real hierarchy: large, confident headings; comfortable body size on phones (at least 16 px). A Latin companion with similar proportions for English (for example Inter or a humanist sans). Persian digits throughout the Persian interface.
- **Shape and space.** Soft corners, generous whitespace, few borders, subtle shadows only where something lifts. Cards are mostly image.
- **Pattern.** At most one quiet geometric motif from girih or tile patterns, used once or twice (for example a footer band or empty states), never behind content.
- **Motion.** Minimal and purposeful; respect reduced-motion settings.
- **Direction.** Every layout works in RTL and LTR from the same components (logical CSS properties).

## Key screens, in priority order

1. Product page: gallery, title, price with delivery, maker card, craft facts, terms, add to cart.
2. Home and explore: a few strong entry points (crafts, regions, makers), then products.
3. Shop (maker) page.
4. Cart and checkout: few steps, clear totals, clear offline-payment instructions.
5. Seller app: dashboard, new listing (Phase 3 adds AI drafts), orders.
6. Operator console: review queue, orders, payments.

## Quality bar

Phone first at 390 px, then 1280 px. WCAG 2.2 AA. Public pages under 150 KB of JavaScript (today about 190 KB). Largest Contentful Paint under 2.5 s on a 4G profile.

## How it will be reviewed

Codex builds the design system and a static mock of the product page, home and seller dashboard in Persian at 390 px. Claude reviews the screenshots against this brief, then shows them to the owner before any screen is rebuilt.
