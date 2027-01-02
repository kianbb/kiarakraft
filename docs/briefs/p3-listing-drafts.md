# Phase 3C, part 2: a draft the maker approves

A maker adds photos and writes a few informal words. On request, AI suggests a name, description, category, product facts and tags in Persian, and short photo tips. The maker sees every suggestion beside their own words and decides field by field. This is the main AI feature of the site. The gateway (`lib/ai/gateway.ts`, `draftListing`), its budget limits and the prompt exist; no screen uses them.

This branch is stacked on `task/p3-product-facts`. Persian first. Follow the finished product form.

## What must always be true

- **Nothing is written into the maker's product without their action.** A draft only fills a form field when the maker presses "use" for that field. The product itself changes only through the normal save, with the normal review. A draft never approves, publishes or submits anything.
- **The maker's own words are never lost.** Using a suggestion can be undone, back to exactly what was there.
- **We do not present a guess as a fact.** A fact marked `uncertain`, or null, is not offered as a value. Notes in `unsupportedClaims` are shown, if at all, only as "please check", never as listing text.
- **No spending without limits.** Every call goes through the gateway and its reservation. One press makes at most one call (plus the gateway's own single retry). With AI not configured, the button does not appear and the form works exactly as today. Do not change or default any budget setting; the owner decides when to switch it on.
- **Only the signed-in maker's own material is sent:** their text and photos they uploaded. Never their name, phone, email, address, shop or other makers' data. The maker is told, before pressing, that the text and up to two photos are sent to an AI service.
- **The server fetches photos only from our own image host,** never from an address someone else can choose: no redirects, a time limit and a size limit.
- A failed, slow or refused draft costs the maker nothing: what they typed stays, they can keep working while waiting, and a readable message says what happened.

If a limit in this brief prevents one of these, stop and report it.

## Scope

1. **Route** `POST /api/seller/listing-draft` with the same origin check, seller check and `expectedUserId` check as the product routes, plus a request limit per maker in the style of the existing ones. Input: the maker's words (name and description, at least 10 characters together) and up to two photo addresses. For a saved product check that the photos belong to it and it belongs to the maker; for a new one accept only addresses in our image account that this maker uploaded, if the address can prove it. If it cannot, say so in your report and use the strictest check available. Request a reduced version (longest side about 1024 px). If photos cannot be fetched, do not silently draft without them: say so and let the maker choose text only.
2. **Record.** One additive table `ListingDraft`: maker, optional product, input text and photo addresses, the returned content, model, prompt version, time, and what the maker did with each field (`accepted`, `edited`, `rejected`, or nothing), stored when the product is saved. The product routes accept an optional draft id and ignore one that is missing or belongs to someone else without failing the save. `accepted` and `edited` are worked out on the server by comparing the saved value with the stored suggestion. Include drafts in the account data export and deletion where products are handled, and add the runtime grants.
3. **Form.** A calm panel after the description: one sentence on what it does, what is sent, and the button "پیشنهاد متن" / "Suggest a draft". While waiting: a status message and a cancel button; the fields stay usable. Then, for each suggested field, the suggestion next to the current value with "use" and, after use, "undo". Category and tags too. No "accept all". Photo tips as a short list. If the maker has changed the text since asking, say that the draft is based on the earlier text. Leaving the page follows the existing unsaved-changes warning.
4. **English.** The draft also contains English text. Do not show or store it in the product in this part; the existing translation path stays as it is. Keep it in the record.
5. **Old path.** The switched-off `PRODUCT_ENHANCEMENT` job is replaced by this. Do not delete its table or job type (hosted data); note in `docs/backlog.md` that it can be retired.
6. **Wording** in `locales/`. Say "پیشنهاد" and "هوش مصنوعی" plainly; no exaggeration, no sparkles.

## Out of bounds

The prompt's rules, models and prices; English editing; generated or edited images; dictation; operator triage; search; buyer pages; new dependencies. About 18 files of product code; stop and report past 24.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow. WCAG 2.2 AA; keyboard only; results announced. No test makes a real AI call or needs a key. New checks:

- Unit: refused addresses (other host, other account, user info, redirect, too large, slow); uncertain and null facts are not offered; what is sent contains only text and photos.
- Integration: not signed in, a buyer, another account, another maker's product or photo are refused with no reservation made; with AI off the route refuses and nothing is stored; a draft is stored with model and prompt version; outcome per field after a save; a foreign draft id changes nothing and the save succeeds; a product save without a draft behaves as before.
- Browser (route answered by the test): ask, use one field, undo it, use again, edit, save, and the stored product holds exactly the chosen values; typing while waiting is kept; cancel; failure; lost connection; a double press sends one request; the button is absent when AI is off.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
