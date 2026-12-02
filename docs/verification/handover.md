# Handover: implement the verification work

**Status: temporary operating brief. Delete when wave 1 is green.**

Read these first, in order: this page, then `README.md` (scope), `tracker.md` (state), `dx-plan.md` (order and acceptance), `dx-review.md` (evidence), `dx-decisions.md` (open calls), `corrections.md` (what “done” means).

## State

- Branch `docs/verification-dx`, head `d2fe9c53 or later`. The branch is local only; push it before pointing a fresh clone at it.
- Main's `7688f3a0` cut this folder to the lean `README.md` and deleted seven documents (`strategy`, `roadmap`, `evidence`, `integrity`, `review`, `feature-map`, `decisions`). Do not restore them.
- `dx-plan.md` governs the order. The unit of progress is a `corrections.md` entry closed — a mechanism exists and the copies are gone — not a wave ticked.
- Ground rule: **no new required step for a contributor, and no new blocking CI job.** Anything that would add either is report-only until the owner decides.

## Two things before code

1. **Preserve the gate-report recovery.** `scripts/gate/gateReport.ts` and its `.d.ts` were lost; the only copy is `/tmp/stacki-gate-report-recovery/{gateReport.js,gateReport.d.ts,runTests.js}`. Confirm it exists. If it does, ask the human to commit it (or copy it to a durable path in the repo) before any other work; `scripts/gate/` is a gate path, so the human makes that change. If it is gone, C1 is a rewrite, not a recovery.
2. **Get the decisions.** A0 is ask-only (`dx-decisions.md` D1), not deny. The batched prompt, Studio platforms, Desktop platforms and the tail/nightly owner are D2–D5; implement only what the human has chosen.

## Gate files and approvals

These files ask the human in every harness (`scripts/agent/core.mts`): `AGENTS.md`, `CLAUDE.md`, `eslint.config.mjs`, Prettier config, `tsconfig*.json`, `scripts/{eslintPlugin,policy,agent}/`, `.githooks/`, `.claude/`, `.codex/`, `.pi/`, `.github/workflows/`, `shared/**/limits.ts`, `docs/enforcement.md`. Do not route around the prompt. Either the human starts the session with `STACKI_ALLOW_POLICY_EDITS=1` after reading the intended change, or the human makes that edit. A0, P1, T0, A5, C2 and every F item touch gate files; batch them so the human approves one coherent change.

Hooks: `pre-commit` runs Prettier, the policy scan and ESLint on staged files; `commit-msg` requires a typed subject and a body; `pre-push` runs the full gate. Never use `--no-verify`. If pre-commit fails with “type that could not be resolved”, `dist/` is stale: run `npm run build:runtime` and retry. That is C-02/P1 happening live.

## Order

Follow `dx-plan.md` §2, wave 0 to 6. The first week from §7, with the recovery first:

| Step | Work | Acceptance |
|---|---|---|
| 0 | Preserve the gate-report recovery (above) | `/tmp` copy is in the repository or a durable path; the human has approved the gate edit |
| 1 | **A0a** snapshot the 51 guarded files around every tool call, print any guarded file changed outside the call's declared paths. Include Bash in the post-tool matcher. | Two days of sessions show no unexplained lines |
| 2 | **A0b** ask, naming the files and their diff stat | Every M6 command asks; `git checkout -- src/app/App.tsx` stays silent; ≤ 10 ms per call |
| 3 | **P1** clean-checkout preflight: `check:changed` names its missing or stale `dist/` in one line | `mv dist /tmp/x && npm run check:changed` prints one line naming `npm run build:runtime`; restore passes |
| 4 | **T0** `stacki/no-ambient-timer` for `src/features/**` and `src/app/**`; expiring allowlist in the shape of `scripts/gate/testTimingAllowlist.json`; seed all 565 sites (361 `src/`, 183 `electron/`, 21 `shared/`) | A new timer fails; every existing site is visible with a count that may only fall; the diagnostic names the root cause, not just the ban. No Scheduler port. |
| 5 | **A1/A2/A3/D2-D/A5** | A1 idle stop < 1 s; A2 seven `tsc` programs bounded at 3, ≤ 8 s warm; A3 edit round trip ≤ 2 s with ESLint at the stop boundary; D2-D prompt shows the guarded diff stat; A5 a new timing entry must lower another, and a below-count fails |
| 6 | Capture the wave-2 baseline: `check:changed` idle, one `gh run view <id> --json jobs` | Recording is in the pull request before any F item lands |
| 7 | Wave 3: **C1** gate report source + `--report`, **C2** upload, **N1** nightly, **Q1** quality report | `dx-plan.md` §2 wave 3 |
| 8 | Wave 4: **F1** balanced shards, **B1–B3** affected selector, **V1** `npm run verify`, **M1** five journeys | `dx-plan.md` §2 wave 4 |
| 9 | Waves 5–6: **D4**, **F5/F2** (owner decision, release contract), **E1**, **B5** | `dx-plan.md` §2 waves 5–6 |

Acceptance is the table row in `dx-plan.md`. Do not weaken it; if it cannot pass, report why and stop rather than shipping a smaller version under the same name.

## Do not build

- `Verified:` stamps, `Check-change:`, required CODEOWNERS, test-integrity, a PR rubric or labels, a feature-map policy test.
- A Scheduler port, mutation testing, differential-vs-last-release, a defect-injection catalogue, a second test runner or E2E framework, pixel diffing, a coverage target, a dashboard.
- A blocking CI job or a required contributor step. A skip is not a pass: a claimed scenario that skips is a failure (C-05).

## Verify and report

- Run the row's acceptance, plus `npm run check:changed` before saying done. Run `npm run check:local` if you touched a compiler or shared config.
- Report per item: what changed, the exact command and result, what did not run and why, and which ledger entry moved.
- Commit messages: typed subject of at most 72 characters, blank line, body saying what and why. One item per commit where possible.
- The failure path is part of the item: a parser or guard change needs its invalid-input test, not only the happy path.

## Stop and ask

- Any gate-file edit, unless the human pre-approved the session.
- Anything that changes what a pull request must prove (F5/F2): that is the release contract.
- A new dependency (AGENTS.md §17 needs a written justification).
- `/tmp/stacki-gate-report-recovery` is missing.
- A wave gate in `dx-plan.md` §3 fails: fix the harness; do not add scenarios.

## First run

1. `git switch docs/verification-dx`, `git status --short`, `git log --oneline -3`; confirm the head is `d2fe9c53` or later.
2. `ls /tmp/stacki-gate-report-recovery`; report whether the recovery still exists.
3. Read `shellWriteVerdict` in `scripts/agent/core.mts` and add one failing test for an M6 row in `test/scripts/agent/agentPolicy.test.ts`; run that suite and report the reproduced verdict.
4. Ask the human for A0's behaviour and the gate-edit mode, then start A0a.
