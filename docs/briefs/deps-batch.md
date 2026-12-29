# Brief: December dependency batch

Coordinator: Claude Code. Implementer: Codex. One concern: bring dependencies up to date in one reviewed change, replacing Dependabot PRs #352, #353, #356, #357, #360 and #361 (their contents are summarised in `docs/briefs/deps-batch-dependabot.md`).

## Do

1. Apply the updates those PRs propose: Next.js 16.5.3 (and `eslint-config-next` to match), React and React DOM 19.3 with their types, Tailwind 4.3 and `@tailwindcss/postcss`, the production minor/patch group, the development group, and the GitHub Actions group (pinned SHAs as Dependabot proposed). Use `npm install` with exact or caret ranges matching the current style; regenerate the lockfile once. Keep the `overrides` from #346 unless an update makes one unnecessary (then remove it and say so).
2. Read the release notes for Next.js 16.5 and React 19.3 and act on anything relevant to this codebase (deprecations, config changes, new warnings). Record what you read.
3. Do not take majors that Dependabot excluded (Prisma 8, TypeScript 7, ESLint major); list them in the handoff with one line each on what upgrading would involve.

## Checks

`npm run verify`, `npm audit --omit=dev` (0) and `npm audit` (report), `npm run test:integration`, `npm run build:local:test` (delete `.next` first if Turbopack cannot bind a port). Do not start the app; Claude runs the browser and HTTP suites. Leave changes uncommitted. Write `HANDOFF.md`: versions before and after, release-note actions, removed overrides, check output, and the deferred majors.
