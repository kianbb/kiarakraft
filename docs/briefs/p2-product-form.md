# Phase 2H: adding and editing a product

Rebuild `app/[locale]/seller/products/new/page.tsx` and `products/[id]/edit/page.tsx` as one shared form, with one shared photo part replacing `components/ui/image-upload.tsx` and `components/seller/ImageUploadManager.tsx`. Follow the finished seller pages (tokens, `max-w-page`, `px-gutter`, type scale, inline messages, the dialog). The user is a maker with a phone, often not technical. Persian first. No mock.

This branch is stacked on `task/p2-seller`.

## Known faults

1. **Edits to category and tags are lost.** The edit form sends them, `PUT /api/seller/products/[id]` ignores them and answers 200. `POST` ignores tags too.
2. **The edit filter refuses normal words.** `/(?:viagra|casino|bet)/i` has no word limits, so an English description with "better" or "between" is refused with a general error. Create and edit check text differently.
3. **Phone photos are refused.** The edit page's server action takes at most 2 MiB and the upload route 5 MiB and 24 megapixels. Ordinary phone photos are larger.
4. **Changing only the stock or price hides an approved product** until it is reviewed again, although nothing that is reviewed has changed.
5. In a batch of new-product uploads, one failure discards the ones that succeeded (`Promise.all`).
6. Raw English messages, `alert()`, hard-coded English ("browse", "Uploading...", "No images uploaded yet"), 8 photos on one page and 5 on the other, blue and gray colours, `left-`/`mr-` spacing.
7. Reordering, removing and describing a photo need a mouse: they appear on hover only and use dragging.
8. A failed load of the edit page silently returns to the list.

## What must always be true

- A seller reads and changes only their own product and photos. The existing ownership checks and the product lock stay.
- Text, category, tag and photo changes of an approved product are reviewed before buyers see them, exactly as today. Only a save whose title, description, category and tags are all unchanged may keep the approval. This is decided on the server, under the product lock, from the stored values, never from what the client says.
- Such a stock or price save must not disturb a running assessment, a translation or a suggestion: for a product that is PENDING, REVIEW or REJECTED keep today's transitions and jobs.
- Nothing is reported as saved unless the server stored it. Nothing the maker typed or uploaded is lost because a request failed.
- Carts and orders keep their own price rules; do not touch them.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **One form**, rendered with the server-side seller check used by `readSellerPage`, for both pages. Order: photos, name, description, category, price, stock, tags. Edit loads its product on the server; another seller's or a missing product shows a clear not-found message with a way back to the list; a database failure shows `LoadError`.
2. **Fields.** Labels above, help below, errors next to the field in the page language, focus moves to the first error. Price and stock accept Persian and Latin digits and separators (`lib/digits.ts`) and show the amount in words of the page, for example "۱٬۲۰۰٬۰۰۰ تومان", under the price. Use `inputMode="numeric"` text fields, not `type=number`. Limits come from `PRODUCT_INPUT_LIMITS`; price at least 1. A plain category choice (native radio buttons or select) that works by keyboard and at 32 px text.
3. **Tags:** comma separated, accept both "،" and ",". Store on create and edit in the shape the readers already use (check every reader of `Product.tags` first: array, or `{fa, en}`). When a listing has `{fa, en}`, edit the list that the form shows and keep the other one untouched.
4. **Category:** store on edit; an unknown slug is a field error on both routes, not a silent blank.
5. **Text checks:** use one shared check for create and edit. Keep refusing scripts and links; drop the substring word list, since moderation reads every text change.
6. **Photos.** Up to 8 on both pages (the server already allows 10).
   - Reduce in the browser before upload: longest side at most 2000 px, JPEG or WebP, at most about 1.8 MB, correct orientation, metadata dropped by the redraw. A small file that already fits is sent unchanged. If the browser cannot read the file, say so and name the file. No new dependency; no `blob:` or `data:` address that the Content Security Policy refuses.
   - Upload one at a time with visible progress by count; keep what succeeded; give each failure its own message with the file name and a retry.
   - Buttons that always show, at least 44 px: make cover, move earlier, move later, remove, describe (alt text). Dragging is not needed. Announce changes to screen readers and keep focus sensible after a move or removal.
   - In edit, photo changes are saved at once today; keep that, say it in one sentence, and say that changing photos sends an approved product to review. Removing a saved photo asks first. One request at a time. The last photo cannot be removed.
7. **Before saving an approved product,** say in one sentence that changed text or photos are reviewed before buyers see them, and that price and stock change at once.
8. **Leaving with unsaved changes** warns (browser `beforeunload` is enough, only when something changed). On failure keep everything and show a readable message; a double press sends one request. After success go to the product list.
9. Delete the two old photo components and dead wording.

## Out of bounds

Prisma schema, AI suggestions (later phase), the review queue, image validation rules on the server, private originals, payments, new dependencies, materials/size/care fields (later phase), and the profile, settings and onboarding pages. About 20 files; stop and report past 25.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow or overlap. WCAG 2.2 AA. Keep the meaning of existing browser, HTTP and integration tests; `createListing` and `updateListing` in `e2e/support.mts` may change to match the new form. New checks:

- Integration: category and tags are stored on create and edit; a stock or price save keeps an approved product public with no new review job; any text, category or tag change sends it to review; PENDING, REVIEW and REJECTED behave as before; another seller's product is untouched; "better" and "between" are accepted, a script and a link are refused on both routes.
- Unit: digit and tag parsing, size calculation for the photo reduction.
- Browser: a photo over 5 MB is reduced and uploaded; one failed photo in three leaves two and a retry; photo order, cover and removal by keyboard; a failed save keeps the typed text; axe and widths in both languages.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
