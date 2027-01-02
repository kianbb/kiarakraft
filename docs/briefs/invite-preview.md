# An open preview with invited accounts

Owner decision, 2 January 2027: show the new version on kiarakraft.com while it is being built. Everyone may look around. Only invited people may create an account, and therefore order or sell. The preview uses its own new database with sample content. It runs in the existing guarded staging mode, which keeps providers off.

## Result

A visitor sees at once that the site is being built and that the products are samples. A friend with an invite code can sign up as buyer or maker and try everything except real payment. Nobody can mistake the site for an active shop.

## Scope

1. Invite codes come from the server setting `KK_INVITE_CODES`, a list of codes with at least 12 characters each. In staging mode a code is always required; without the setting, registration is closed. Outside staging nothing changes. Compare in constant time, never log a code, and count wrong codes in the existing registration limit.
2. The registration form asks for the code only when it is needed, says where to get one, keeps all typed fields after a wrong code, and can take the code from a link fragment (`#invite=…`) so that it never reaches server logs. The server decides; the form is only a convenience. Check every other way an account or maker role could be created.
3. A slim line above the header on every page in staging mode: the site is being built, products are samples, no real orders or payments. In Persian and English, not closable, readable on phones, and without layout shift or extra JavaScript.
4. A "نمونه / Sample" mark on product cards, product pages and in the cart for every product in staging mode. Checkout and the order result say again that no money should be sent. Transfer details are never shown in staging mode.
5. Search engines: `noindex` on every page and response in staging mode, in addition to the existing robots file. Structured data and sitemaps offer nothing to index.
6. Features that need a provider must be honest in staging mode: photo upload, forgotten password, contact form and email receipts say that they are not active in the preview instead of failing or claiming success.
7. Simple visit counts through the existing `Event` table if it already records page views; otherwise leave them out and write one backlog line. No new tracking service.
8. The access table in `docs/access.md` and the staging guide describe the preview.

9. Sample content for the preview database, as a guarded script `scripts/staging/seed-samples.mjs` with the data in its own file:
   - It runs only in staging mode after the existing identity check of the database, never in production or against an unmarked database, and refuses to run if the database contains a user, shop, product or order that it did not create. Running it twice gives the same content.
   - Three shops and eight products from `.local/samples/data.mts`, with the descriptions, facts and translations there. Products keep stock, and one is sold out. Use fixed `kk_sample_` identifiers. No orders, no reviews: invented reviews on a public site would be dishonest.
   - Sample makers have no usable password. One operator account gets its email and password from environment variables of the person who runs the script, with at least 16 characters, stored only as a hash and never printed.
   - Photos move from `.local/samples/photos` to `public/samples/` at their present quality. Keep the file names.
10. A page `/legal/photo-credits` in both languages, linked from the footer in staging mode only: each photo with title, author, licence with link, source link, and the remark that it was cropped. It also says that the pieces shown belong to their makers, collections or owners and are not for sale here. Data: `.local/samples/credits.json`. Some licences require this credit, so a test checks that every file in `public/samples` has an entry.

11. Contact details. The phone number and street address are placeholders, and the domain has no mail service, so every address on the site bounces today. Keep contact details in one server-side place, read from settings: one public email address and one phone number, both empty by default. Show a detail only when it is set, everywhere: footer, contact, help, legal pages, structured data, email templates. When no address is set, the legal and help pages refer to the contact page, and the contact page says plainly that support opens with the first real orders and that invited testers can reply to the person who invited them. Do not change other legal wording. The sender address of emails is not part of this.
12. Delivery page and terms: "last updated" is 2 January 2027, because their content changed. One date per page, not one for all.

## Out of scope

Hosting setup, running the script on the hosted database, a page to manage invite codes, connecting photo or email services, per-person codes.

## Tests

- Registration in staging mode: no setting, missing code, wrong code, right code, for both roles; limit after repeated wrong codes; no code in logs or answers.
- Outside staging mode registration works without a code and none of the marks appear.
- Every public page type has the line, the sample marks and `noindex`, in both languages, within the page weight limits.
- No transfer details in staging mode even when they are set.
- Never weaken an existing check. Run `npm run verify`, `npm run test:integration` and `npm run test:application`, and report what you could not run.
