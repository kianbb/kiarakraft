# Phase 2C: browse and search page

Rebuild `app/[locale]/explore/page.tsx` and `components/explore/*` in the approved look. There is no mock for this page: follow the finished home and product pages (tokens, `max-w-page`, `px-gutter`, `ProductCard` grid, type scale). The owner wants it familiar, clean and finished, Persian first.

## Scope

1. **Heading.** Title, or the category name when one is chosen, or "results for …" for a search, then one plain line with the number of products. Remove `SearchStats` and its empty remarks ("exact match", "good results", search time).
2. **One search box.** The header already has one on every page, so remove the second one here. On this page the header box shows the current `q`, and searching from it keeps the other filters but returns to page one. Other pages must stay statically rendered: use `useSearchParams` only behind a small Suspense boundary, without layout shift or losing what the visitor typed.
3. **Categories** as a row of links (all + five): 44 px high, sideways scroll on phones, `aria-current` on the chosen one, other filters kept.
4. **Sort and filters.** Sort stays a select. "Filters" holds price from/to and "verified sellers only". Desktop: a compact row, always visible. Phones: one button with the number of active filters that opens the panel. A real `<form>` with labels, applied with a button. Prices accept Persian, Arabic and Latin digits and thousands separators (extend `lib/quantity.ts` or share its digit code), show a short error when "from" is above "to", and appear in the page language's digits. Replace the dollar icon.
5. **Active filters** as removable chips with a translated accessible name ("remove filter: …"), 44 px touch area, and one "clear all".
6. **Counts.** Show a category or price count only if it is right. Today category counts never show, because `facets.categories[].id` is a database id compared with a slug. Fix this simply or remove the counts and the unused facet code on the page.
7. **Grid** of `ProductCard` like the home page: two columns on phones, four on desktop, right `sizes`, first row not lazy.
8. **Nothing found:** a short message, "clear filters" when there are any, and the category links. No blue box.
9. **Page numbers:** links, not buttons inside links; `nav` with a label; `aria-current="page"`; digits of the page language; 44 px; reading order follows the page direction. No `dir` overrides.
10. **Robust URLs.** Bad `page`, `minPrice`, `maxPrice`, `sort` or repeated parameters never cause an error page or `NaN`; a page past the end shows the last page. Titles and descriptions in metadata are translated, with the translated category name.

## Keep

Search behaviour and ranking in `lib/search*.ts`, public product rules, unknown category = no products, URL parameter names, existing browser-test meaning.

## Out of bounds

Semantic search, new filters, database changes, new dependencies, other pages apart from the header search box. About 15 files; stop and report past 25.

## Acceptance

Persian and English at 360, 390 and 1280 px and with 32 px browser text: no overflow or overlap, right direction, page-language digits. WCAG 2.2 AA. Works with the back button: controls always match the URL. Browser tests: choose a category, filter by price typed in Persian digits, remove a chip, search from the header with a filter on, go back; a nothing-found search. Unit tests for parameter parsing.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
