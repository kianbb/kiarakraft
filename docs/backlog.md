# Backlog

Findings that did not block a merge under the review stopping rule (see `docs/redesign-plan.md`, section 4), and visual issues seen in audit screenshots. Each line names its source. Claude schedules these as ordinary tasks.

## Design phase (Phase 2)

- Home: the featured category image is broken and shows its alt text. Source: audit screenshots, PR #348.
- Desktop navigation: no gap between the logo and "Home". Source: audit screenshots, PR #348.
- Persian pages show the footer address ("Tehran, Iran") in English. Source: audit screenshots, PR #348.

## Evaluation harness (from Codex review of PR #351)

- Dimension scoring ignores units: "145 x 228 inches" passes against a centimetre reference. Compare measurements with units and flag conflicts.
- Negation matching crosses sentences: "Made in Shiraz. Unknown dimensions." passes. Keep negation within the claim's sentence.
- Preflight failures (token-count endpoint rejecting a model or key) are reported as invalid drafts. Report them separately and stop the run.
- Treat "uncertain" attributes and self-reported uncertainty as passes in the faithfulness score (see decision 0001).
