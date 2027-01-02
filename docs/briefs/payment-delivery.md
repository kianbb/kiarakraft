# One payment step and one set of delivery numbers

Owner decision, 2 January 2027: build the payment structure now and add the details later. Delivery prices must be the same everywhere. A courier service may be connected later; none is chosen.

Today a buyer places an order and is never told where to send the money. Checkout also offers cash on delivery, although the operator has to confirm a transfer before anything is sent. The delivery page names other prices, times and options than checkout charges.

## Result

After ordering, a buyer knows exactly how to pay: amount, account, and what to write with the transfer. Every price and delivery time on the site comes from one place.

## Scope: payment

1. One list of payment ways in `lib/payments`, used by checkout, the payment routes and the texts. Each way says whether it is available. Only bank transfer is available now. Remove cash on delivery from checkout.
2. Checkout shows bank transfer as the selected way, with one sentence that the account details follow after ordering. Online payment appears below it as not available yet ("پرداخت آنلاین، به‌زودی" / "Online payment, coming soon"). It cannot be chosen, and the server refuses it too.
3. Transfer details come from server settings: account holder, bank, card number and IBAN. Add them to `.env.example` empty. Read them in one server-only function that checks them: card number with 16 digits and a valid Luhn check, Iranian IBAN with a valid mod 97 check. Holder plus a valid card or IBAN is the minimum. If a given value is invalid, show none of the details and log a warning without the value. Never guess or show half a number.
4. The result page and the order page show, while the transfer is pending: the amount, the account details, a copy button for each number (Latin digits without spaces or separators), and a request to write the order number in the transfer note. They disappear once the payment is confirmed or the order is cancelled. Use one shared panel. Recheck pending transfers on the server when returning through history, restoring a cached page or returning to a tab. Hide numbers and copy buttons during the check while reserving their space, and show them again if the check itself fails. Preserve focus and scroll, with no polling or refresh loop.
5. If no details are set, the same place says that the team will send the account details, and that the buyer should not transfer money before that. This is the expected state until the owner gives an account.
6. Email addresses are unverified. In either account state, send only confirmation that the order was placed, its number and amount, one sentence explaining that payment details are on the order page after signing in, and a button linking to that page. Build the absolute link in the buyer's language from `PUBLIC_APP_BASE`, never from request headers. Exclude account settings, instructions to pay, products and delivery details. Keep the pending-transfer check before sending.
7. Only the buyer of that order sees the details. They must not appear in public pages, client bundles, logs, error reports, or cached responses.
8. Local development and tests use clearly artificial details with the holder "نمونه / Sample account" and numbers that pass the checks but belong to nobody's known account. Production never falls back to them.

## Scope: delivery

9. `lib/shipping.ts` holds price and working days per method. Checkout, product page and delivery page read from it. Texts take numbers as parameters, so no price or delivery time is written in `locales`.
10. Values stay as charged today: standard 50,000 toman and 5 to 7 working days, express 120,000 toman and 2 to 3 working days, pickup free.
11. The delivery page lists exactly these methods. Remove what checkout cannot do: economy delivery, free delivery above an amount, next-day delivery, the table of countries and times, and SMS updates. Say that orders are delivered within Iran for now. Keep the rest of the page, including preparation times by the maker, but label those clearly as separate from the delivery time.
12. The payment line in the terms and the help answer about transfers name bank transfer only. Change no other legal wording.
13. Keep the structure open for a later courier: the price of a method is read through one function that receives the order's method, and nothing else in the code compares prices or names of methods with fixed values. Do not build a courier interface.

## Out of scope

Connecting an online gateway (next task), storing bank details in the database, uploading a receipt, promotions, fees, the order number (separate task), courier services.

## Tests

- Setting checks: valid, missing, one invalid, card only, IBAN only; no value in the log.
- Result page and order page in both states and both languages. Check identical email content with and without settings in each language, the localized absolute link and the absence of transfer settings and product data. Nothing after confirmation or cancellation. Another signed-in person and a visitor see nothing.
- The server refuses an unavailable way of paying.
- The delivery page, product page and checkout show the same prices and times; a check fails if `locales` holds a delivery price or delivery time again.
- The browser story uses the block on the result page and copies a number. Check that returning after operator confirmation removes the instructions, including Back navigation and tab restoration.
- Never weaken an existing check. Run `npm run verify`, `npm run test:integration` and `npm run test:application`, and report what you could not run.
