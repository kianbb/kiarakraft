# Phase 2F: the maker's shop page

Rebuild `app/[locale]/shop/[handle]/page.tsx` and its `not-found.tsx` in the approved look. There is no mock: follow the finished home, browse and product pages (tokens, `max-w-page`, `px-gutter`, `grid-cols-pair`, `ProductCard`, `ExplorePagination`, type scale). The owner wants it familiar, warm, clean and finished, Persian first.

## Known faults

- `?page=abc`, `-1`, `1.5` or a repeated `page` can cause an error; a page past the end shows an empty shop with no way back.
- Words are chosen with `isRTL ? … : …` in the code, the not-found title is always Persian, and old grey and blue colours remain.
- The seller's phone number is published, but the forms never tell sellers that it will be.
- The website link accepts anything that starts with "http".
- The card passes `img.alt`, and the date and count are not handled like the other new pages.

## What must always be true

- Only public products appear (`publicProductWhere`), and counts match what a visitor can open.
- Nothing private about the seller reaches the browser: no phone, address, user ID, email, verification notes, documents or national ID data, neither in the HTML nor in the server component data. Select only the fields that are shown.
- "Verified" appears only when `verified` is true. No invented numbers, ratings or claims.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **Header.** Banner when there is one, otherwise no empty box; round picture or the first letter of the name; shop name as `h1`; verified mark with words, not colour alone; place (city, province, without repeats); the seller's own story (`bio`) with its line breaks; website as a plain external link only if it is a valid http(s) URL; number of products; "on Kiara Kraft since" month and year in the page's calendar. Leave out anything that is empty. Long names, long handles and a long story must not break the page. Show a long story fully, no "read more" script.
2. **Phone.** Do not select or show it. Leave the stored value and all seller forms as they are.
3. **Products.** The same grid as the browse page: two columns on phones, four on desktop, right `sizes`, first row not lazy, real approved ratings as now. Keep newest first, with the ID as a tie-breaker so pages never repeat or skip a product.
4. **Pages.** Reuse the browse page's pagination (share the component and URL parsing where that is simple). Bad values mean page one; a page past the end shows the last page. Count and list must come from one consistent read.
5. **No products yet:** a short friendly message and a link to browse all products.
6. **Not found:** the page language, a clear message, links to browse and home. An unknown handle still answers as not found.
7. **Metadata:** translated title and description, canonical and language alternates like the product page; the banner or the picture as the sharing image when there is one.
8. All words in `locales/*.json`. Digits and dates follow the page language; the handle stays Latin with `dir="ltr"`. Use `contentLang` for seller-written text.

## Out of bounds

`app/api/**`, Prisma schema, seller and admin pages, `ProductCard` behaviour, product reviews of sellers, following or messaging a shop, new dependencies. About 15 files; stop and report past 25.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px browser text: no overflow or overlap. WCAG 2.2 AA. Existing browser and HTTP tests keep their meaning. New browser checks in both languages: a shop with products (name, verified mark, count, cards, axe, widths), a bad and a too-high page number, a shop without products, an unknown handle, and a phone number stored for the seller that appears nowhere in the HTML or the RSC answer. Unit tests for any new parsing.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
