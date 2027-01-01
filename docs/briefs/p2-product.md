# Phase 2C: product page

Rebuild `app/[locale]/(public)/product/[slug]/page.tsx` to match the product view in `.local/reference/approved-look.html` (`<main id="product">`, body `data-v="new"`). Tokens, header, footer, home page and `ProductCard` are done on this branch; reuse them. The owner approved the home page ("just the way I remembered, but better"): keep that feeling, Persian first.

## Scope

1. **Photos.** Today only the first photo shows. Show all of them, in `sortOrder`: one large square picture and a row of thumbnails when there is more than one. Thumbnails are real buttons with a clear selected state, usable by keyboard and touch. Photos are not cropped so that part of the item disappears: use `object-contain` on the muted surface for the large picture. Real `sizes`; only the first picture loads eagerly. One bundled fallback when a photo is missing or fails (`/placeholder-product.jpg` does not exist).
2. **Details,** in this order: breadcrumb (home, category, title) instead of the back link, title, price with the existing currency conversion, stock, rating if there is one, maker card (name, region, verified mark, link to the shop), quantity and add to cart, wishlist, description with line breaks kept, tags.
3. **Buying.** Replace `alert()` in `AddToCartButton` with the existing `sonner` toast, with translated messages; never show a raw API or English error to a Persian buyer. Keep the session, login redirect and `cart:updated` behaviour exactly as it is. Out of stock: a clear message and no buy controls; the wishlist stays.
4. **Quantity.** `QuantitySelector` is shared with the cart. Buttons at least 44 px, translated labels, digits in the page language. Typing keeps working with Persian, Arabic and Latin digits, and out-of-range input returns to the last valid value. The cart must behave as before.
5. **Terms.** One short block with facts from the code only: the lowest delivery price (`SHIPPING_PRICES`; pickup is not delivery) and the return window (`RETURN_WINDOW_DAYS`, counted from recorded delivery, paid orders). Import the constants; do not copy the numbers.
6. **Reviews.** The five newest `APPROVED` reviews: stars, title, text, date. No reviewer name or any other user data, and select only the fields shown. No reviews: no section.
7. **More like this.** Up to four other public products from the same category, using the existing public product rules and `ProductCard`. None found: no section.

There are no fields for materials, technique, size or care yet. Do not invent them or show empty rows; they come with Phase 3.

## Keep

ISR (`revalidate = 60`) and static params: read no cookies, headers or session on the server. Metadata, JSON-LD, analytics trackers, translation fallbacks, 404 behaviour and the existing public product filters. Move the page's localisation code into a small helper only if that makes the page clearer.

## Out of bounds

Cart, checkout, explore and seller pages apart from the shared quantity control. No new dependencies or database changes.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px browser text: no overflow, no overlap, right direction, digits of the page language. WCAG 2.2 AA. Browser tests: thumbnails change the picture by keyboard; quantity typed in Persian digits reaches the cart; adding shows the translated toast; out of stock shows no buy button. Use unit tests for digit parsing. At most about 15 files; stop and report past 25.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
