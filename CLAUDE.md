@AGENTS.md

## Non-negotiable

Stacki works with any size page or project: never cap user content (AGENTS.md rule 11).

## Gates

- Before you finish, run `npm run check:changed`. It is the same check the stop hook runs.
- The full gate is `env -u ELECTRON_RUN_AS_NODE npm test`; the pre-push hook runs it, CI runs it
  nightly (`suite.yml`). CI on every pull request runs the static checks and the Windows risk set.
- While iterating, `env -u ELECTRON_RUN_AS_NODE npm test -- <suite>` runs only the named suites:
  incremental builds, no clean, no whole-tree checks. It never replaces the full gate.
- `docs/enforcement.md` maps every AGENTS.md rule to the check that holds it.
- Releasing a version: `npm run release:preflight`, then `npm run release:ship -- --confirm`;
  docs/release-runbook.md has the stops and fixes (patch versions only: 1.4.x).
