# Faults found while rehearsing the presentation

Claude Code walked the whole story on 2 January 2027 in Persian: a maker signs up and adds a product, the operator approves both, a buyer finds it, orders, the operator confirms and sends, the buyer reviews and returns. Every step works. These points would be noticed by an audience. Keep the changes small, reuse what exists, and keep both languages equal in meaning.

## A. Pages that show old facts

Product and home pages are stored for 60 seconds. `revalidateProduct` and `revalidateReviews` only refresh tags that no page uses, so after a sale or an approved review the product page still shows the old stock and no review.

1. Refresh the stored public pages of a product (home and product page, both languages) whenever something they show changes: stock after a confirmed payment, stock returned by a cancellation, a review published or withdrawn, and a maker's price, stock, text, photo or deletion change. Refresh after the transaction has committed.
2. Use one function for this. Remove tag functions and constants in `lib/cache.ts` that no reader uses, if that is provable with a search.

## B. Order result and progress

1. A successful order ends at `/order/failed?reason=manual`. Give success its own address, `/{locale}/order/placed?orderId=…`. Keep `/order/failed` for failures, and let old links with `reason=manual` still reach the right page. Ownership checks stay as they are.
2. The buyer's timeline shows "preparing shipment" from the moment of ordering, above "payment confirmed". Show it only once the payment is confirmed, after that step.
3. The status "در انتظار / Pending" says nothing. For an order waiting for its transfer use "در انتظار تأیید پرداخت / Awaiting payment confirmation" for buyers, makers and the operator. Check other uses of the same key first; reviews and returns keep their own words.

## C. Before the cart

1. A visitor who presses "add to cart" lands on the login page without a reason. Show one short line there, only in this case: sign in or create an account to add products to the cart. Keep the return address through registration, as today.
2. The "added to cart" message is set in a different font, smaller than the site's text, and covers the header. Use the site's font and size, place it so that it does not cover the header on a phone, and add a link to the cart. Check every other message shown this way.

## D. Makers and the operator

1. New makers read "contact the Kiara Kraft coordinator for approval". That is wrong: a new shop already appears in the operator's list. Say that Kiara Kraft is reviewing the shop, that they will get an email, and that they can add products meanwhile. Keep the refused and identity-collection texts as they are.
2. With identity collection off, `/seller/onboarding` is an almost empty page with the same sentence. Redirect it to the seller start page and remove links to it that no longer help. With identity collection on, nothing changes.
3. The header shows "Become a seller" to a signed-in operator. Show them a link to the operator start page instead, in the desktop header and in the phone menu. Access checks do not change.
4. On a maker's page for the operator, make "products waiting for approval · n" a link to the product queue when n is above zero. After approving a maker this is the next step.
5. In the maker's product list, hide the search form when the maker has no products at all, and show the "add product" action inside the empty message.

## E. Showing products and shops

1. Home page selection and "you may also like": products in stock first. Order otherwise as today. Explore and search do not change.
2. Cards name the shop, while the product page names the person. On the product page show the shop name as the link, and the maker's display name and region below it. Structured data and everything private stay as they are.
3. The shop page shows an automatic address such as `@shop-qmlwohrf`. Remove that line from the page. The address itself does not change.

## F. Words (Persian)

- "آدرس خط ۱" and "آدرس خط ۲ (اختیاری)" are word-for-word translations. Use "نشانی (خیابان، کوچه، پلاک، واحد)" and "توضیح بیشتر برای پیدا کردن نشانی (اختیاری)". In English use "Street address" and "More details to find the address (optional)".
- In checkout, show phone and postal code in Persian digits, as on the receipt. Stored values stay in Latin digits.
- Write "دست‌ساز", not "دستساز". Write "سفارش‌ها" in the seller pages, not "سفارشات". Do not touch the legal, shipping and returns pages: their wording waits for the owner.

## Out of scope

Payment methods and payment instructions, delivery prices and promises (owner decides), the order number (next task), product and shop addresses, new dependencies, migrations.

## Tests

- Extend the browser story: after the operator confirms the payment, the product page shows the reduced stock without waiting; after a review is published, it shows the review. Neither may use a fixed wait or a changed cache time.
- The success address, old `reason=manual` links, the timeline before and after payment, the login reason (present after "add to cart", absent otherwise), the operator's header link, and the redirect of the empty onboarding page.
- In-stock products come first on the home page and in "you may also like".
- Both locales, phone and desktop, as in the existing suite. Update `docs/access.md` and the access table for the new page.
- Never weaken an existing check. Run `npm run verify` and report what you could not run.
