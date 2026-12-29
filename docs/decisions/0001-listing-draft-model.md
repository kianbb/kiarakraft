# 0001: Model for AI-assisted listing drafts

Date: 29 December 2026. Status: provisional, to be re-run with real seller photos in Phase 3B.

## Question

Can a current OpenAI model turn product photos and a short, informal Persian seller description into a faithful Persian and English listing draft for under USD 0.05?

## Evaluation

Harness: `eval/` (Vercel AI SDK 7, structured output validated with Zod, prompt `eval/prompts/draft-listing.v1.md`). Dataset: 15 items across khatam, termeh, minakari, pottery and carpets or kilims, using 17 openly licensed Wikimedia Commons photos and seller-style Persian descriptions written for the test. Run on 29 December 2026; total cost USD 0.25.

| Model           | Valid drafts | Literal faithfulness check | Cost per draft | Median latency |
| --------------- | ------------ | -------------------------- | -------------- | -------------- |
| `gpt-6-luna`    | 15/15        | 13/15                      | USD 0.0008     | 7.1 s          |
| `gpt-6.1-terra` | 15/15        | 13/15                      | USD 0.0053     | 8.7 s          |
| `gpt-6.2-sol`   | 15/15        | 11/15                      | USD 0.0104     | 7.4 s          |

Manual review by Claude Code of the flagged drafts and a side-by-side reading of the Persian:

- No model made a forbidden claim (invented city, size, age or material).
- Every "missing fact" was a model declining to state a material the seller text did not give, marking it uncertain instead. Sol's extra flags were its own lists of what it could not confirm (for example that a "Bijar" kilim was woven in Bijar, or that a bowl is food-safe). Both are desired behaviour; the literal checker counts them as failures and should be refined.
- All three write fluent Persian. Sol uses accurate craft vocabulary (ترنج، بته‌جقه، لاجوردی، قرمز آجری، زرد اخرایی) and reads like an expert description; Luna is fluent but generic; Terra is in between.

## Decision

Use `gpt-6.2-sol` for listing drafts: about one US cent per draft (USD 10 per 1,000 listings), well under the USD 0.05 target. Keep `gpt-6-luna` as the candidate for cheaper, simpler tasks (tags, short translations) once those are evaluated. Model IDs stay in configuration, not code.

## Open

- Re-run on real seller photos (phone quality, cluttered backgrounds) before relying on the result.
- A native Persian reader (the owner or partner) should spot-check the side-by-side report.
- Refine the faithfulness scorer to treat "uncertain" and self-reported uncertainty as passes.
- Compare one non-OpenAI model when an API key for another provider is available.
