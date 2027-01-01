# Phase 3C, part 1: product facts

Buyers of handmade goods ask what a thing is made of, how, where, how big it is and how to look after it. Today a maker can only write this somewhere in the description. Add five short, optional facts that the maker fills in, the operator reviews and the buyer sees. No AI is added in this part; part 2 (assisted drafts) will fill in the same fields for the maker to approve.

This branch is stacked on `task/p2-shop-details`. Persian first. Follow the finished seller and product pages.

## What must always be true

- A maker reads and changes only the facts of their own products. The existing ownership check and product lock stay.
- No fact reaches a buyer before it was reviewed. On an approved product, a changed, added or removed fact sends the product to review exactly as a changed description does. This is decided on the server, under the product lock, from the stored rows.
- Everyone who reviews a product sees its facts: the operator on the moderation page, and the automatic assessment in its input. A fact must not be a way around either.
- A price- or stock-only save, or a save that sends the same facts again, keeps the approval, the revision and outstanding work, as today.
- A save that does not mention facts (older client) leaves them unchanged. An emptied field removes that fact.
- We never invent, guess or complete a fact. A missing fact is not shown, and no "unknown" is shown in its place.
- Existing products, orders and hosted data are untouched: the migration only adds.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **Data.** New table `ProductAttribute`: `id`, `productId` (cascade on product delete), `key` (enum `MATERIAL`, `TECHNIQUE`, `REGION`, `DIMENSIONS`, `CARE`), `value`, unique on `(productId, key)`. One value per fact, in the maker's own words and language; translation comes later. Write the SQL migration by hand in the style of the latest ones, including any runtime grants those use. Check every place that lists tables for grants, export, cleanup, fixtures or account deletion.
2. **Input.** One optional `facts` object on create and update, validated in `lib/product-input.ts` with limits in `PRODUCT_INPUT_LIMITS` (160 characters each, care 400), trimmed, with the same plain-text check as the title. Unknown keys are refused. Create stores the product and facts in one transaction; so does update.
3. **Form.** A group "مشخصات محصول" / "Product details" after the category, with the five fields, each with a short example as help text, all marked optional once for the group, not five times. Errors, focus, the unsaved-changes warning and "keep what was typed" work as for the other fields. Dimensions is free text (for example "قطر ۲۰ و ارتفاع ۸ سانتی‌متر"). Care uses a small textarea.
4. **Product page.** Show the facts that exist as a real description list near the description, in a fixed order: material, technique, region, dimensions, care. Nothing at all when there are none. The value keeps its own direction (`dir="auto"`); when it is Persian text on the English page, mark its language.
5. **Moderation page.** Show the same list with the listing.
6. **Automatic assessment.** Pass the facts with the other listing fields through `lib/moderation-ai.ts` and `triageInput`. If the prompt has to change, add a new version file instead of editing `v1`.
7. **Wording** in `messages/fa.json` and `messages/en.json`. Natural, short Persian for a maker who is not technical.

## Out of bounds

AI drafting, translation of facts, search and filters on facts, showing facts on cards, cart or orders, the categories themselves, photos, payments, new dependencies. About 15 files of product code; stop and report past 20.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow, including a 160-character value without spaces. WCAG 2.2 AA. Existing tests keep their meaning. New checks:

- Integration: facts are stored on create and read back; changing, adding and removing one on an approved product each send it to review and raise the revision; the same facts again, a stock-only save and a save without `facts` keep approval and facts; another maker's product is untouched; unknown key, too long value, link and script are refused on both routes with nothing stored; deleting a product removes its facts.
- Unit: the assessment input contains the facts.
- Browser: a maker fills in facts, they appear in moderation and, after approval, on the product page in both languages; a product without facts shows no empty heading; axe and widths.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
