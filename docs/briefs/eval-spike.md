# Brief: evaluation spike for Persian listing drafts

Owner: Claude Code (coordinator). Implementer: Codex. Plan reference: `docs/redesign-plan.md`, section 9 item 1 and Phase 3B.

## Question to answer

Can a current OpenAI model turn one or two product photos plus a short, informal Persian seller description into a good listing draft (Persian and English title and description, category, attributes, tags, photo tips) for under USD 0.05 per draft? Which model is the cheapest that is good enough?

## Scope

A stand-alone harness in `eval/`, with its own `package.json` and lockfile so it does not touch the application's dependencies. Node 22, TypeScript run with `tsx`. Use the Vercel AI SDK (`ai` 7.x) with `@ai-sdk/openai` 4.x and `zod` 4, structured output validated by a Zod schema.

### 1. Dataset: `eval/dataset/items.json`

15 items across at least five Iranian craft types (for example: khatam inlay, minakari enamel, termeh or other textile, pottery or ceramics, carpet or kilim, metalwork or ghalamzani, wood). For each item:

- one or two real photos from Wikimedia Commons with a licence that allows reuse (CC0, CC BY or CC BY-SA, or public domain). Record for each photo: file page URL, direct image URL at about 1024 px wide (use the Commons thumbnail URL), author, licence and licence URL. Use the Commons API to find them; do not guess URLs. Verify each URL returns an image.
- `sellerText`: a short informal Persian description of the kind a seller would type on a phone (one to three sentences, some typos or missing details are realistic). Write it yourself from what the Commons page says. It must not contain facts that the photo and Commons description do not support.
- `reference`: the facts a correct draft must contain or must not contradict (craft type, material, technique, region if stated on Commons, approximate size only if stated), plus `mustNotClaim` (for example: a specific city or size if none is known).

Do not download images into the repository. The harness fetches them at run time into `eval/.cache/` (gitignored).

### 2. Draft schema: `eval/src/schema.ts`

Fields: `titleFa`, `titleEn`, `descriptionFa` (60 to 150 words), `descriptionEn`, `category` (one of the app's categories: read them from `prisma/` seed or fixtures, or `locales/fa.json` categories), `attributes` (`material`, `technique`, `region`, `dimensions`, `care`, each nullable with an `uncertain` flag), `tagsFa`, `tagsEn` (at most 8 each), `photoTips` (Persian, at most 3), and `unsupportedClaims` (empty array expected; the model lists anything it was unsure about).

### 3. Prompt: `eval/prompts/draft-listing.v1.md`

Persian-first instructions: keep to what the photo and seller text support, never invent dimensions, origin city, age or materials, prefer "uncertain" over guessing, natural Persian for Iranian buyers, faithful English (not marketing exaggeration). Include the craft glossary terms (khatam, minakari, termeh, ghalamkar, ghalamzani, kilim, sofal) with their Persian spellings.

### 4. Runner: `eval/src/run.ts`

- `--models a,b,c` and `--limit n`. Model IDs come from the command line, not code.
- Reads the API key only from the file `~/.config/kiarakraft/openai-eval.key` (path overridable by `OPENAI_EVAL_KEY_FILE`). Never print, log or write the key. Refuse to run if the file is missing or not mode 600.
- For each item and model: call once, record latency, input and output tokens, and cost from a price table in `eval/prices.json` (USD per million input and output tokens, with a `source` URL and `checkedOn` date per model; leave values for Claude to fill in). Retry once on a transient error.
- Hard budget: stop the run before it would exceed `--max-usd` (default 3).
- Write `eval/results/<date>-<model>.json` (all outputs, usage, cost, latency, errors) and `eval/results/<date>-report.md`.

### 5. Automatic scoring: `eval/src/score.ts`

- Schema validity.
- Faithfulness: reference facts present (material, technique, craft type), and no `mustNotClaim` item asserted in Persian or English text. Use simple normalised matching with the glossary (Persian normalisation: Arabic ي and ك to Persian ی and ک, remove zero-width non-joiner differences and diacritics, Persian and Arabic digits). Report misses rather than guessing.
- Length and tag-count limits.
- The report has one table per model (validity, faithfulness rate, mean cost, p50 and p95 latency) and, for each item, the Persian title and description side by side across models, so a person can judge Persian quality.

### 6. Tests

Unit tests for normalisation, scoring and the budget guard, using recorded fake responses (no network). `npm test` inside `eval/`.

## Out of bounds

No changes outside `eval/`, `docs/briefs/` and `.gitignore`. No calls to OpenAI from your sandbox: you have no key and must not look for one. Do not read `~/.codex*` or any credential file. Claude runs the real evaluation.

## Checks

`cd eval && npm install && npm test && npx tsc --noEmit`, plus `node --import tsx src/run.ts --help`. Verify every image URL in the dataset returns HTTP 200 with an image content type. Leave changes uncommitted and write `HANDOFF.md` at the worktree root: dataset summary with licences, design notes, check output, and anything Claude must fill in (prices).
