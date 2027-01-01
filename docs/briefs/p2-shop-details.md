# Phase 2J: the maker's shop details

Replace `seller/profile` and `seller/settings` with one page, `seller/profile` ("shop details"); `seller/settings` redirects to it. Restyle the short `seller/onboarding` page. Follow the finished seller pages (`readSellerPage`, `SameUser`, tokens, `Notice`, inline messages, the photo reduction in `lib/product-photo.ts`). Persian first. No mock.

## Known faults

1. Two pages save the same fields, with different rules. One sends every field, so an old tab silently overwrites newer values.
2. Hard-coded English and leftovers of 2025: "V3-S1 Foundation Preview", "John Doe", "Shop Handle 🆕", two contradicting notices.
3. Profile picture and banner are typed as web addresses. Any address on any site is stored and shown to buyers, and an address the image optimizer does not allow breaks the shop page.
4. City and province appear on the public shop page but cannot be edited anywhere.
5. The server limits nothing but the bio: `shopName: ''` is ignored silently, names of any length are stored, and `website` accepts any scheme.
6. `alert()` pop-ups; a failed load shows an empty page; the address being taken is reported as a general failure; two people choosing the same address at once gives a 500.
7. The page does not say what is public. Phone and address look public.

## What must always be true

- A seller reads and changes only their own shop. The save carries the account the page was made for; another account is refused with 403 before anything is written (same rule as the product form).
- A save changes only the fields the seller changed on this page. Nothing is reported as saved unless stored. Nothing typed is lost after a failure.
- Pictures come only from our own upload. The server accepts a picture address only if it is null, equal to the stored value, or an asset in this seller's own folder on our image host (parse the URL; do not compare by prefix alone).
- `verified`, `verificationNotes`, `nationalIdHash`, role and email cannot be changed here, whatever is sent.
- Phone and address stay private: they are never added to a public page, API or metadata.

## Scope

1. **Public part** with the sentence "buyers see this" and a link to the public shop page: picture, banner, shop name, public name, about the shop (bio), city, province, website, shop address.
   - Pictures: choose, reduced in the browser, uploaded through `/api/upload/image`, preview, replace, remove, retry after failure. Each has a readable purpose and a neutral placeholder when empty.
   - Shop address (handle): shown as a full link, left to right. Changing it is a separate small step that warns that old links stop working. Say so if it is taken, also in a race.
   - Website: http or https, without user name or password; adding `https://` for a bare domain is fine.
2. **Private part** with "only Kiara Kraft sees this": full name, phone, address, email (read only, no promise about changing it). Phone accepts Persian and Latin digits and is stored in Latin digits; keep the check loose (international numbers are fine).
3. Shared limits in one file for browser and server: shop name and public name 1 to 100, bio 500, city and province 100, phone 32, address 1000, website 2048, full name 1 to 100. An older longer value may stay as long as that field is not changed.
4. Errors next to fields, focus to the first one, messages in the page language, unsaved-changes warning, a double press sends one request. After saving stay on the page and say so.
5. Unverified shop: one plain sentence on what happens next, as on the dashboard. `seller/onboarding` with identity collection off: same look and link. Do not touch the form shown when it is on.
6. Update links (menu, dashboard), delete dead wording and the settings page.

## Out of bounds

Prisma schema, identity documents, verification, deleting replaced pictures from the image host, redirects from old shop addresses, review of shop texts by the operator, changing email or password. About 12 files of product code; stop and report past 16.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow or overlap. WCAG 2.2 AA. Keep the meaning of existing tests. New checks that fail on the present code: every field is read back from the database after a save; an unchanged field is not overwritten by an old tab; each forbidden field is ignored or refused; foreign picture addresses are refused (other host, other seller's folder, look-alike host, encoded path) and the stored one still works; another account is refused; address taken, and taken in a race; public shop page and metadata contain neither phone nor address; picture replace and failure in the browser; axe and widths.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds, browsers, PostgreSQL or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
