# DX implementation plan

**Status: proposal for approval.** The evidence is in `dx-review.md`, the open calls are compared in `dx-decisions.md`, the maintainer's plan is `README.md`, and the unit of progress is [`corrections.md`](./corrections.md).

**The constraint, taken from `README.md` and applied to every item here:** no new required step for a contributor, and no new blocking CI job. Every item below costs a contributor nothing, and the plan is judged by entries in the corrections ledger, not by waves completed.

**Effort** is agent-days, rough: `S` under half a day, `M` a day, `L` two to three days.

## 1. The plan on one screen

| Wave | Goal | Items | Closes | Their item? | Effort |
|---|---|---|---|---|---|
| **0** | Close the hole in the guard that replaced the removed checks | A0 | C-01 | — | S |
| **1** | Stop the copies, and make a clean checkout explain itself | T0, P1, A1, A2, A3, A5, D2-D | C-03, C-02 | P1 = their #1 | M |
| **2** | Remove CI waste | F0, F4, F6, F7, F3 | — | — | M |
| **3** | Make the runs say what they did | C1, C2, N1, Q1 | C-04 (recovery), C-05 | C1 = their #4, N1 = their #2 | M |
| **4** | Make the right test cheap, and give the driver a vocabulary | F1, B1, B2, B3, V1, M1 | C-05 | V1 = their #3 | L |
| **5** | Finish the ledger of tolerated failures, then the platform calls | D4, F5, F2 | — | D4 = their #6 (report half) | M |
| **6** | Intake and shape | E1, B5 | — | — | S |

Wave 0 first because it is the one item that defends a decision already made: the lean plan removed test-integrity, the trailer and required reviews on the strength of "`AGENTS.md` already protects the gate files from agents", and that guard does not hold (`dx-review.md`, M6).

Wave 1 puts the timer freeze ahead of CI work on purpose. The talk's order is: a correction becomes a check or an API change, then **the old copies are deleted**, then the agent gets a way to check behavior, and only then anything automatic. 565 ambient timers with 40 justifying comments is what "the copies were not deleted" looks like.

## 2. Wave detail

### Wave 0 — close the hole (A0, C-01)

| Item | Work | Acceptance | Gate file |
|---|---|---|---|
| A0a | Snapshot the 51 guarded files around every tool call; **print** any guarded file a command changed outside the edit's declared paths. No refusal. | Two days of sessions show no unexplained lines. | `scripts/agent/hook.mts`, `.pi/…`, `.claude/settings.json`, `.codex/hooks.json` |
| A0b | Flip the same code to `ask`, naming the files and their diff stat. | Every command in the M6 table prompts; `git checkout -- src/app/App.tsx` stays silent; ≤ 10 ms per call. | same |

Tests: one case per M6 row in `test/scripts/agent/agentPolicy.test.ts`, plus "a specific non-gate file still passes".

**Chicken and egg:** A0 edits gate files. Either the human makes this change, or the session starts with `STACKI_ALLOW_POLICY_EDITS=1`.

### Wave 1 — stop the copies, and make a clean checkout explain itself (T0, P1, A1, A2, A3, A5, D2-D)

| Item | Work | Acceptance |
|---|---|---|
| **T0** | **Forbid new ambient timers where features are written** (`src/features/**`, `src/app/**`): `setTimeout`, `setInterval`, `requestAnimationFrame`. Existing sites go on an expiring allowlist in the shape `test-timing` already uses — file, count, reason, added, expiry, and a window the scanner caps. The diagnostic names the root cause: time belongs behind one port, and a comment cannot be the guard. | A new timer in those folders fails. Every existing site is visible with a count that may only fall. The 40 justifying comments become allowlist entries and can then go. |
| **T1** | Not a separate rule: the guidance lives in T0's diagnostic, at the moment the code violates it. No comment lint. | The diagnostic says why, not just "forbidden". |
| **P1** | **Clean-checkout preflight** (their #1): `check:changed` names its missing `dist/` prerequisite in one line instead of dozens of `TS2307`, with the one command that fixes it. | `mv dist /tmp/x && npm run check:changed` prints one line naming `npm run build:runtime`; restoring `dist` passes. |
| A1 | Stop hook returns in under a second when nothing changed since the last passing stop on this HEAD. | `check:changed` on a clean tree **< 1 s** (now 18.7 s). |
| A2 | Run the seven `tsc` programs with bounded concurrency (3), first failure wins. | Warm 7-project check ≤ 8 s (now 15.2 s). |
| A3 | Post-tool keeps Prettier and the policy scan; ESLint moves to the stop boundary over the change set. | Edit round trip ≤ 2 s (now 8.5 s+); the stop hook still refuses on any lint finding. |
| A5 | Close the two holes in the timing ratchet: a new entry must be paid for by lowering another, and a below-count fails instead of being reported. | Adding an entry without lowering another fails; lowering a count in the same commit passes. |
| D2-D | The tool-call prompt shows the guarded file's diff stat and every guarded file the call touched. No grant. | A five-file policy task still prompts five times, each showing `+48 −3`. |

T0 is the only item here that needs a new lint rule; it is also the only one that deletes copies. A1–A3 and D2-D are the loop's cost. One pull request is fine.

### Wave 2 — CI waste (F0, F4, F6, F7, F3)

| Item | Work | Acceptance |
|---|---|---|
| F0 | CI installs with `npm ci --ignore-scripts`, then exactly the steps a job needs; builds happen once. `postinstall` stays for people. | A job log shows one build, not two; a compile error no longer fails a step called "install". |
| F4 | `policy` and `static` become one Linux job. | One install and no compiler program twice. |
| F6 | `setup-node` caches `studio/package-lock.json` too. | A warm install is cache-served on all three platforms. |
| F7 | A classify job so a docs-only PR runs one job, required checks short-circuited green. | A README PR finishes in ~1 min and satisfies branch protection. |
| F3 | One `build` job per platform uploads `dist`; its four shards restore it. | A shard log shows the restore, not `build:clean`; a tree that does not match the commit fails loudly. |

Record one `gh run view <id> --json jobs` before and after in the pull request. **If the timings show the laggard is the last shard rather than install and build, do F1 first** — the order is by expected gain.

### Wave 3 — make the runs say what they did (C1, C2, N1, Q1)

| Item | Work | Acceptance |
|---|---|---|
| C1 | **Gate report** (their #4): rebuild `scripts/gate/gateReport.ts` from `dist/scripts/gate/gateReport.js` and its `.d.ts` (saved in `/tmp/stacki-gate-report-recovery`), re-wire `--report=<path>`, add the parse test. | A report is written and parses; each malformed shape and bound has a test; a skipped stage is recorded as `skipped`, never as passed. |
| C2 | Upload it from `check.yml` and link it in the job summary. | A red job names the failing suite, its duration, its output tail and the reproducing command. |
| N1 | **Nightly, non-blocking real-app run** (their #2): Style soak, Design-mode soaks, crash recovery; cached fixture install keyed by `studio/test/fixtures/site/package-lock.json`; a red run opens an issue. | The job log shows the soak ran, not `# skip`. The pull-request loop is untouched. |
| Q1 | **Quality outcome, next to the duration report**: revert rate from `gh` over the last 50 merged pull requests, and one named user-visible behaviour — `bench:page-edit` and `bench:insert` against the previous release's numbers. | The report prints the pair the talk pairs: what shipped, and what happened to reverts and to the behaviour we chose to protect. No target numbers. |

C1 comes before their #3 on purpose: it is smaller, and it is what makes the nightly and `verify` measurable. Q1 is the one number this plan was missing; it is a report, never a gate.

### Wave 4 — make the right test cheap, and give the driver a vocabulary (F1, B1, B2, B3, V1, M1)

| Item | Work | Acceptance |
|---|---|---|
| F1 | Shard assignment from the gate report's per-suite durations (greedy longest-first, stable tiebreak), hash as fallback. | Slowest shard within 15% of the mean; ≤ 3 `alone` suites per shard and the two longest apart; the property test still holds. |
| B1 | `npm test -- --affected[=<ref>]`: module graph, transitive closure, a reason per suite, unknown → everything. | A change to `src/features/style/panelField.ts` names its suites and their reasons, in ≤ 90 s. |
| B2 | Graph cache under `node_modules/.cache`, keyed by content hash. | Warm graph ≤ 2 s; a corrupt cache selects everything. |
| B3 | `reads:` declarations in `testSuites.ts`; a measured always-run floor that only shrinks. | The floor is printed and pinned by a test; changing `docs/**` selects nothing. |
| V1 | **`npm run verify -- --feature=<id>`** (their #3) wraps `soakLaunch`/`soakDriver`, writes `report.json` and screenshots, runs on demand. | The Style-panel journey passes from a clean checkout; a deliberate regression fails with the step named; a skip for a claimed feature fails. Never in CI's required path. |
| M1 | **The feature map the driver needs** — and only that: five journeys, each with how a person reaches it and what proves it works. **No folder-coverage test.** | `verify --feature=style/panel-edit` resolves; an id with no scenario is refused; the map deletes nothing else and grows only when a scenario does. |

M1 exists because V1 cannot take `--feature=<id>` without it, and because "the thing in the left sidebar" is not a specification. It is the map the talk describes — behaviour, not files — and it is deliberately not the policy test the lean plan removed.

### Wave 5 — finish the tolerated-failure ledger, then the platform calls (D4, F5, F2)

| Item | Work | Acceptance |
|---|---|---|
| D4 | Finish their #6: `knownFlakes.mts` gains an owner and an expiry the release script enforces; one report joins quarantine, the timing allowlist, corpus expectations and known flakes. | An entry with no expiry is invalid; one report lists every tolerated failure with its age. |
| F5 | **Drop macOS from Studio's verify; keep Linux and Windows** (`dx-decisions.md` D3). | One matrix entry gone; Windows keeps the 18 CRLF/`win32` suites covered. |
| F2 | **Linux + Windows on a PR, macOS on `main` and nightly** (D4), after F1. | A macOS regression is caught before a release, not on every pull request. |

F5 and F2 change what a pull request must prove, so they need the owner's written decision and an entry in `dx-decisions.md`.

### Wave 6 — intake and shape (E1, B5)

E1: an issue template asking for the feature, the reproduction, expected/observed and the evidence. Not a PR template, not labels.

B5: `npm run shape:report`, advisory, for the files a change touched. It cannot fail.

## 3. Gates between waves

| After | Gate | Command |
|---|---|---|
| 0 | No unexplained A0 lines over two days | session logs |
| 1 | A new timer in `src/features/` fails; clean checkout names `dist` in one line; idle stop < 1 s; edit round trip ≤ 2 s | `check:changed`, `check:local`, one deliberate timer |
| 2 | No job slower than before; PR wall clock down | `gh run view <id> --json jobs`, before/after |
| 3 | A report exists and parses; a skipped stage is recorded as skipped; the nightly log shows the soak ran; Q1 prints a revert rate | `npm test -- --report=/tmp/r.json`; workflow logs |
| 4 | Affected verdicts match a full run on `main` for 10 commits; `verify --feature=` passes and fails on a deliberate regression | two runs on one commit |
| 5 | No platform regression reaches a release undetected | the tag proof still requires all three on `main` |

## 4. What blocks what

- **A0 before anything that removes a check.** It is what makes "`AGENTS.md` protects the gate files" true.
- **T0 before the CI work.** The copies are the lesson the next change learns; a faster loop teaches it faster.
- **C1 before F1** (durations) **and before D4's report**.
- **M1 before V1** (`--feature=` needs an id), and **V1 before any PR-level use of `verify`**, which is not in this plan at all.
- **F1 before F2:** dropping macOS shards with hash-balanced shards moves the soaks onto Windows.

## 5. Decisions

Compared in [`dx-decisions.md`](./dx-decisions.md). Settled by the evidence:

| Decision | Outcome | Why |
|---|---|---|
| Required `CODEOWNERS` review | **No** | GitHub forbids self-approval; a solo maintainer's PRs could never merge. |
| Blocking test-integrity and a required `Check-change:` trailer | **No** | The 86 removed test titles were intentional contract changes; the incident history supports the sweep class, not test deletion. |
| Feature map | **Yes as the driver's index (M1); no as a folder-coverage test** | `verify --feature=<id>` needs an id; a policy test over `src/features/*` is the second backlog the lean plan rejected. |
| Ambient timers | **Freeze and allowlist (T0); no Scheduler port** | 565 sites is too large to convert now; stopping the copies costs one lint and a list that only falls. |

Still open: A0's ask-only behaviour, grants versus the batched prompt, Studio's platforms, Desktop's platforms per PR, and who triages the tail.

## 6. Declined, with the reason

| Declined | Reason |
|---|---|
| A `Scheduler` port across 565 sites | The refactor is large and the copies are the urgent problem; T0 stops the growth, and a port can follow with a measured payoff. |
| A comment lint, or a 99% comment ban | The talk's target is comments that justify workarounds, and this repo's comments carry design rationale that `AGENTS.md` §13 requires. T0's diagnostic is the moved guidance. |
| `Verified:` stamps | The gate report holds what they would index. |
| Required `CODEOWNERS`, blocking test-integrity, required trailer | Infeasible or unevidenced; A0 closes the hole they were meant to cover. |
| PR template, rubric, finding labels | Paperwork on every pull request. |
| Mutation testing, differential-vs-last-release, defect-injection catalogue | No payoff measured yet; reopen when a bug class keeps escaping. |
| Evidence coverage and recall metrics | Q1 is the pair worth keeping; coverage and recall measure checks, not outcomes. |

## 7. First week, concretely

1. Decide A0's behaviour (ask only, per `dx-decisions.md` D1).
2. Land A0a in observe mode, then A0b — closing C-01.
3. Land P1 — one line, their first item, and it closes C-02.
4. Land T0 with the allowlist seeded from the 565 sites, so the copies are visible and the count only falls.
5. Capture the wave-2 baseline while those land: `check:changed` on a clean tree, and one `gh run view --json jobs`.
6. Then A1–A3, A5, D2-D.

## 8. Definition of done

| Claim | Measure |
|---|---|
| Nothing here slows a contributor | every item carries "no required step, no new CI job" in review |
| A correction stops recurring | its ledger entry is `closed`, and its copies are deleted or expiring |
| A clean checkout explains itself | `check:changed` with no `dist/` prints one line and one command |
| The agent can show behaviour | `verify --feature=<id>` writes steps, expected/observed, screenshots, and fails on a skip |
| A request in user words reaches a feature | the id resolves to an entry path and a scenario |
| Verification is the cheap default | idle turn < 1 s, edit round trip ≤ 2 s, affected run ≤ 90 s, PR p95 ≤ 10 min |
| A red run diagnoses itself | the gate report names the suite, the duration, the tail and the repro command |
| Quality is tracked, not assumed | Q1 prints revert rate and one named behaviour beside the volume |

## 9. Retirement

This plan is a plan, not memory. When wave 4 lands, `dx-plan.md` collapses into one status table in `docs/verification/README.md`, and `dx-review.md` and `dx-decisions.md` are deleted the way the maintainer deleted the seven documents before them. `corrections.md` stays: it is the only page here whose value does not end when the work does.

## 10. Debt this plan accepts

- **DEBT: A0 is a snapshot, not a sandbox** — a command that changes a guarded file and reverts it inside one call leaves no trace — accept the gap; `core.mts` already says the hooks are guard rails, and CI remains the gate.
- **DEBT: the always-run floor (~150 suites) in B3 stays larger than ideal** — declaring `reads:` for every suite is a separate sweep — shrink it as each fixture-reading suite declares its paths, and pin the floor with a test.
- **DEBT: F1's durations come from one platform** — a suite slow only on Windows will unbalance a Windows shard — regenerate from per-platform durations once C1 has run on all three for a week.
- **DEBT: the nightly has no owner yet** — a red run opens an issue nobody may read — give it an owner before the job lands, not after.
- **DEBT: C-04 has no mechanism** — the ledger carries an open entry with prose where a check belongs — the recurrence guard adds a refusal, which breaks the plan's own constraint, so it waits for a proposal that does not.
