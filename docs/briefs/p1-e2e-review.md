PR #348 (your Phase 1E work) passed all 30 browser tests and CI, including the new browser-e2e job. Since then PR #347 (durable job queue) merged into main. I have started `git merge origin/main` in this worktree; it stopped with conflicts in:

- app/[locale]/seller/products/new/page.tsx
- app/api/seller/products/route.ts

Step 1: resolve both conflicts, keeping main's job-queue behaviour (enqueue inside the transaction, `Product.revision`, single ordinary submit action while AI enhancement is disabled: English "Create Product"/"Update Product", Persian "ایجاد محصول"/"به‌روزرسانی محصول") and this branch's layout and moderation-queue changes. Update the Playwright helpers for the new submit button names. Do not commit; leave the resolved files staged with `git add` (you may run `git add` on them if your sandbox allows; otherwise say so).

Step 2: a Codex review of PR #348 found eight issues, full text in `.local/audit/codex-review-348.md`. Fix all of them:

1. [P1] Approval must be bound to the listing revision the operator reviewed: the moderation page submits the `Product.revision` it rendered; approval fails with a clear localized message and asks for re-review if the revision changed (including image add, remove or reorder, which now increment `revision` on main).
2. Browser runs must use the marked test database for both the app and the fixtures, never `kiarakraft_dev`. Keep the loopback and identity guards.
3. A failed reassessment after a seller edit must go to the manual review queue (`REVIEW`), same as creation.
4. The moderation page shows every listing image (or links to an admin-only full preview).
5. The queue supports pagination and a reject action with a reason (localized in both languages), audit-logged like approval.
6. The seller journey starts from a fresh synthetic seller: register, complete onboarding, become eligible, then create the listing. Clean up the created account and data afterwards.
7. `ProductStatusBadge` shows a localized explanation for `REVIEW` in both languages.
8. `MarkPaidButton` handles 409 separately with localized guidance and refreshes the row.

Add tests for 1, 3 and 5 (unit or HTTP), and keep the browser journeys covering 1, 5 and 6. You cannot run Chromium; Claude will. Run `npm run verify` and `npm run build:local` (delete `.next` first if Turbopack fails to bind a port), and `npm run test:integration` (the database is running). Leave the app stopped. Write HANDOFF.md and print it.
