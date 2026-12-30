# Brief: Phase 3A, AI gateway on the Vercel AI SDK

Coordinator: Claude Code. Implementer: Codex. Plan: `docs/redesign-plan.md` Phase 3A. Decision: `docs/decisions/0001-listing-draft-model.md`. Reference implementation of a working call: `eval/src/provider.ts`, `eval/src/schema.ts` and `eval/prompts/draft-listing.v1.md` (keep `eval/` itself untouched).

One concern: one module that every server-side AI call goes through. No new user-facing feature in this task (assisted listing is Phase 3C).

## Do

1. Add `ai` (7.x) and `@ai-sdk/openai` (4.x) as dependencies (`npm install --legacy-peer-deps --ignore-scripts`), matching the versions `eval/` uses.
2. `lib/ai/`:
   - `config.ts`: per-task model and provider from environment (`AI_MODEL_DRAFT_LISTING`, `AI_MODEL_TRANSLATE`, `AI_MODEL_TRIAGE`, with defaults from decision 0001: `gpt-6.2-sol` for drafting; leave the others unset until evaluated, meaning the task is unavailable). No model IDs anywhere else in `app/` or `lib/`.
   - `gateway.ts`: task functions `draftListing`, `translate`, `triageListing` with Zod input and output schemas; structured output through the AI SDK; invalid output is a failure. Every call reserves budget with the existing `lib/ai-budget.ts` before the request and settles measured usage after; on denial no provider call is made. Timeout, at most one retry with a new reservation, and a typed failure result the UI can show.
   - Usage record per call: provider, model, task, prompt version, input and output tokens, cost, latency, success, using the existing `AIUsage` table (forward migration only if a column is missing).
   - `prompts/`: versioned prompt files; start `draft-listing.v1.md` from the eval prompt.
   - Paid calls stay disabled unless the existing explicit enable flags and budget caps are set, exactly as today.
3. Route existing callers through the gateway: `lib/moderation-ai.ts` (triage), `lib/product-enhancement-openai.ts` (drafting; enhancement stays disabled by `PRODUCT_ENHANCEMENT_ENABLED` as on main), and `lib/translator.ts` (LLM translation as an option alongside Azure and mock; Azure stays the default until Phase 3E). Delete the hardcoded `gpt-5-mini-2025-08-07`, `gpt-image-1` and `dall-e-3` references and `lib/image-gen.ts` if nothing else needs it (the plan forbids generated product images). Remove the direct `openai` SDK dependency if nothing uses it afterwards.
4. The local launcher must keep stripping provider keys; add any new variables to its isolation tests.

## Tests

Gateway unit tests with a mocked AI SDK model (the SDK provides test helpers): schema validation failure, budget denial makes no call, retry with a new reservation, timeout, usage recording. Integration test that a reservation and usage row are written and settled on the marked test database. No live provider calls in tests.

## Checks

`npm run verify`, `npm run test:integration`, `npm run build:local` (delete `.next` first if Turbopack cannot bind a port), `npm audit --omit=dev`. Do not start the app. Leave changes uncommitted. Write HANDOFF.md: files, config variables, what was deleted, check output.
