# Verification: lean plan

**Status: proposal, nothing here is built.** Cut down from cusable's original package so it never makes
a change slower to write, review or release. Ground rule: **no new required step for a contributor, and no
new blocking CI job.** Anything below that would block a pull request or add paperwork stays out until it
has run as report-only and proved it saves time.

Sources: Lauren Tan's [“All Code Is Slop (Except Mine)”](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine)
and the Claude Code team's [“How the Claude Code team thinks about verification”](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/).

## Why

The static gate is strong. The weak spot is the real app: the Style-panel soak is opt-in behind `STACKI_SOAK`,
the Design-mode soaks skip on a clean CI runner (the fixture's `node_modules` is not installed), and a
passing run leaves no record of what was exercised.

## Kept (each one saves time or is free)

| Idea | Why it stays | Cost to contributors |
|---|---|---|
| **Clean checkout just works.** `npm run check:changed` builds or names its missing `dist/` prerequisite in one line. | Stops stale-build errors being mistaken for real bugs. | None, it removes friction. |
| **`npm run verify -- --feature=<id>`** wraps the existing soak harness (`soakLaunch`, `soakDriver`) and writes `report.json` and screenshots. **Run on demand, never required.** | Fast, reproducible real-app check when you want one. | None unless you run it. |
| **Gate report.** `npm test -- --report=<path>` lists failed suites, tails and reproduce commands. | Faster diagnosis. | None. |
| **Nightly real-app run, non-blocking.** Style soak, Design-mode soaks, crash recovery. A red run opens an issue. | Catches what jsdom misses without touching the PR loop. | None. |
| **Cached fixture install in the nightly job only.** | Lets the soaks run instead of skip. | None. |
| **Expiry on allowlists and known failures** (owner and expiry date, one report). | Stops permanent holes. | A date on entries you already add. |

## Removed (these would have slowed development or releases)

| Removed | Why |
|---|---|
| Feature map and policy test that every `src/features/*` folder needs an entry | A second backlog to maintain before a feature counts as done. |
| `Verified:` commit stamps | Ceremony on every commit. |
| `Check-change:` trailer, test-integrity blocking check, required CODEOWNERS review | Adds approvals and blocks refactors. `AGENTS.md` already protects the gate files from agents. |
| `verify-smoke` job on pull requests | Another macOS job in the PR loop. The nightly run covers it. |
| PR template rubric and finding labels | Paperwork. |
| Mutation testing, differential-vs-last-release, defect-injection catalogue, timer ratchet and scheduler port, one shared generator/shrinker | Large projects with no clear payoff yet. Reopen one if a specific bug class keeps escaping. |
| Evidence coverage, check recall and other metrics | Nothing to measure until the report exists. |

## Order, if any of it is built

1. Clean-checkout preflight for `check:changed`.
2. Cached fixture install and the non-blocking nightly run.
3. `npm run verify` for the Style panel, then the Design-mode copy-safety check.
4. Gate report.
5. Expiry on allowlists.

Stop if any step adds time to the PR loop or to `release:ship`.
