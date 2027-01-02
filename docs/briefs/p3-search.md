# Phase 3F, part 1: search that understands Persian

Make browse search find what a Persian buyer types. No AI, no embeddings, no new dependency, no cost per search. Meaning-based search and "similar items" are a later part.

## What happens today

Measured on the sample catalog, which has a green glazed pottery bowl ("کاسهٔ سفالی لعاب سبز"), enamel work and a category "Ceramics" shown as «سرامیک»:

| Query                                    | Result                                                     |
| ---------------------------------------- | ---------------------------------------------------------- |
| کاسه                                     | the bowl                                                   |
| کاسهٔ, کاسه‌ها, کاسه ها                   | nothing                                                    |
| كاسه, ميناكاري (Arabic ي and ك)          | nothing                                                    |
| تِرمه (vowel mark)                        | nothing                                                    |
| مینا کاری, مینا‌کاری (space, half-space) | nothing                                                    |
| کاسه سبز, سبز کاسه                       | nothing: the words are not next to each other in the title |
| سرامیک                                   | nothing: the Persian category name is not searched         |
| چوب گردو, ۲۰ سانتی‌متر                   | nothing: product facts are not searched                    |
| bowl on the Persian site                 | nothing: only the page's language is searched              |
| کاسح (one wrong letter)                  | nothing                                                    |

Reasons: `lib/search.ts` compares raw text, uses the English text configuration, and treats several words as one phrase. The same long condition is written twice, for the list and for the count. If the database fails, the browse page says "no products found".

## What must be true afterwards

1. **One meaning of "the same text"**, applied to the catalog and to the query: Arabic and Persian forms of ی and ک (also ى, ة, ۀ, هٔ and the alef forms) are equal; vowel marks and tatweel do not matter; half-space, space and joined spelling find each other; Persian, Arabic and Latin digits are equal; letter case and Latin accents do not matter.
2. **Every word counts, order does not.** A product matches when each word of the query is found somewhere in it: title, tags, category name (both languages), product facts, maker and shop name, description, in Persian and in English, whatever the page's language. The plural endings ها and های, and the ezafe, do not prevent a match.
3. **One wrong letter** in a word of four letters or more still finds the product, but only when no product matches exactly. The page then says plainly that these are similar results. A query with nothing similar shows "nothing found". Do not fill the page with weak matches.
4. **Order of results:** all words in the title first, then tags, category and facts, then maker, then description only. Within a group: in stock before sold out, then newest. Chosen sorts (price, newest, oldest) keep working. The order is stable between pages.
5. Filters, page numbers and the shown total always agree with each other, and the list and the count use the same condition, written once.
6. Only products a buyer may see are searched. Nothing private (operator notes, review reasons, maker contact details, unpublished text) can influence a result. A translation or fact that is not shown to buyers is not searched either; see how the product page decides this.
7. A failed read is an error with a retry, never "nothing found".
8. `%`, `_`, `\`, quotes, `<b>`, emoji and very long input are treated as plain text and never cause a server error. Input that holds only signs or spaces behaves like an empty search.

Persian stays readable: what the buyer typed is shown back exactly as typed.

## Approach

Your choice, with these limits: one normalisation rule with one home, so catalog and query cannot drift apart; if it exists both in SQL and TypeScript, a test compares the two on the same examples. An additive migration is allowed (next number `20270103000100`), safe on existing data. Newly saved or edited products are found at once, without a job. Aim: under 100 ms in the database for 5,000 products on the local machine; include a small reproducible measurement script only if it stays small.

Remove what this replaces: the old rank function may stay in the database, but dead code goes. `/api/search/suggestions` and `lib/search-cached.ts`: check whether anything uses them and remove them if nothing does.

Also in scope, from `docs/backlog.md`: going Back between two addresses with the same price filter keeps a price that was typed but not applied.

## Out of bounds

Embeddings, AI, translation, a suggestions menu, a synonym dictionary, the look of the browse page beyond the two messages (similar results, error), seller and operator searches, new dependencies. About 12 files of product code; stop and report past 16.

## Acceptance

- Every row of the table above finds the right product, and an unrelated product does not appear for it. «ترمه» does not bring the kilim.
- Unit test for the normalisation rule. Integration tests against PostgreSQL for points 1 to 6 and 8, with totals and pages, and a product edited, withdrawn and published again.
- Browser test in both languages: two words in any order, Arabic letters, a wrong letter with the message, nothing found, a failed read with retry, then a filter on the results and Back.
- Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow. WCAG 2.2 AA.
- Keep the meaning of existing tests, including `test/search.partial.test.ts`.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
