# Information pages and the general "not found" page

The last public pages without the finished look: about, contact, help, terms, privacy, returns, delivery, an unknown address, the error page and the offline page. No migration, no new dependency.

## What is wrong today

- An unknown address (`/fa/nothing-here`) shows a bare English "404 This page could not be found." without header or language.
- Help has two questions. Contact has old form fields, shows raw English server errors ("Invalid message: …") on the Persian page, and says nothing useful when the connection drops.
- The legal pages use about ten colours for boxes, Latin digits and English month names in Persian text, English terms ("Platform", "Seller") as labels in the Persian terms, large icons beside titles, and bullets that leave the page edge in right-to-left.
- The four legal pages repeat the same layout code, 1,000 lines in all.

## What must be true afterwards

1. **One layout** for about, help and the four legal pages: readable column, title, short intro, sections with headings, lists inside the margin in both directions, the tokens of the finished pages. Calm: one tinted box at most per page, no coloured status boxes, no decorative icons. Long legal pages start with links to their sections.
2. **The legal wording stays as it is.** Do not add, remove, soften or correct any promise, period, price, right or address in terms, privacy, returns and delivery, in either language. The owner is reviewing it. Allowed: Persian labels for the English terms in the Persian definitions list, and dates and digits written in the page's language. Keep the dates themselves. A test compares the promises before and after: every text value of these four pages is unchanged except an explicit list of those labels, and every one of them still appears on its page.
3. **Help answers real questions** from how the shop works today, each checked against the code: placing an order, paying by transfer and when it is confirmed, following an order, asking for a return (link to the returns page, do not restate periods), saving products, opening a shop, when a product becomes visible, adjusting photos, a forgotten password, changing the language. Two groups: buyers and makers. Plain sentences, links to the right page. Do not state delivery prices, delivery times, payment ways or return periods: link to the page that does. Persian is written first and naturally, not translated.
4. **Contact** uses the fields and messages of the other finished forms: errors beside the field in the page's language, focus on the first one, typed text kept after any failure, one message per press, "too many attempts" and "no answer" told apart, success announced. The server answers with codes, not sentences, and never passes on the provider's error text. A message with a line break, quotes, `<` or a link arrives as it was written; escape on output instead of rejecting or changing it. Keep the limits and the rate limit.
5. **Unknown address:** the finished look with header and footer, in the language of the address (Persian when it has none), a search field or a link to browse, and home. Status 404, not indexed. Reuse `components/CatalogNotFound.tsx` if it fits. Check addresses with and without a language, and below existing sections (`/fa/seller/nothing`, `/en/legal/nothing`). Signed-in pages must not reveal more than before.
6. **Error and offline pages** in the finished look and in the right language. "Try again" works. The offline page must still work without a connection and without private content: read `public/sw.js` and its tests first.
7. The footer's phone number and email stay untouched.

## Out of bounds

Changing any promise (see 2), the footer's contact details, cookie banners, a blog, a knowledge base, chat, new languages. About 15 files of product code; stop and report past 18.

## Acceptance

- Browser, both languages, 360, 390 and 1280 px and 32 px text: each page opens with one h1, no overflow, axe clean, links in the contents list lead to their sections and all footer links work.
- Browser: an unknown address in the three forms above with status 404, language and links; contact with an empty field, a lost connection, too many attempts and success, text kept.
- Unit or HTTP: contact codes; the stored or sent message equals the typed one; provider error text never reaches the browser; the comparison of legal texts.
- Every help answer names, in the final report, the code that proves it.
- Keep the meaning of existing tests, including the offline and service worker tests.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, contradictions you noticed between the legal pages and the code.
