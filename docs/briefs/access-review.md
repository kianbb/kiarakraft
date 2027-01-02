# Who may see and do what

One table of every entry point and who may use it, and a test that proves it on the running app. This is the authorisation review from the trial readiness checklist.

## People

Visitor, buyer A, buyer B, seller A (verified shop), seller B (another shop), a seller who is waiting or refused, operator. Plus two stale sessions: an operator whose role was taken away after signing in, and a deleted account.

## Work

1. **Inventory.** Every `route.ts` with each exported method, every page under `app/[locale]`, and every server action. Write `docs/access.md`: entry point, who may use it, whose data it touches, and where the check happens (file and function). Keep it short enough to read; group entry points with the same rule.
2. **Test in the running app.** Extend the HTTP application tests (`test/application.http.test.mjs`, in its own helper file) with a table: entry point, method, person, expected answer. Cover for each person:
   - no access without signing in, and no access with the wrong role;
   - buyer B cannot read or change buyer A's orders, addresses, cart lines, returns, reviews or saved items;
   - seller B cannot read or change seller A's products, photos, drafts, orders, documents or shop, and does not see another seller's part of a shared order;
   - a seller sees only the buyer details needed to send an order, and only for orders with their products;
   - a waiting or refused seller cannot publish, and nothing of theirs is public;
   - only the operator reaches operator pages and actions. A role taken away works at once, not when the session ends;
   - a deleted account's session gives nothing.
     For refused changes, check the database as well as the status: nothing may have changed. An answer for someone else's item must look the same as for an item that does not exist, where that is already the rule.
3. **Nothing forgotten.** The test lists the route files and exported methods from the source and fails when one is missing in the table. New routes must be added on purpose. Do the same for server actions and for pages under `seller`, `admin` and `account`.
4. **Other doors.** Check by reading, and add a test where a rule can break: fields a client may not set (role, price, owner, status, verification), ids in the body instead of the address, requests from another site (`withCSRF`), private answers stored by a shared cache, private data inside the page payload (RSC) and in error answers, and links in emails.
5. **Fix what is wrong.** Small and local fixes go in this change, each with a test that fails first. If a fix needs a schema change or a product decision, do not build it. Describe it in the answer.
6. **Remove dead doors.** Routes nobody calls (for example `api/admin/seed`, `api/diag`, `api/fx/update`, push routes) are extra risk. Report for each who calls it. Remove a route only when nothing in the app, the scheduled jobs, the workflows or the docs uses it.

## Limits

- The repository is public. Write findings that are not fixed here to `.local/audit/access-open.md`, never into tracked files.
- Synthetic data only, in the isolated local database. No hosted service, no real address.
- No new dependency, no new permission model, no visual change. Keep the existing helpers and use them where a route checks by hand.
- Do not weaken or skip a check to get a green run.
- Codex cannot run PostgreSQL or the built site here. Run typecheck, lint, Prettier and unit tests, and say what is unchecked. Claude runs the rest.

## Done when

- Every route, action and private page is in the table and in the test.
- Each fix has a test that fails on the old code.
- `docs/access.md` can answer "who can see a buyer's phone number?" in one look.
