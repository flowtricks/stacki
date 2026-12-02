# Tracker

**Status: live operating table.** This is the one page that says what is done, what is blocked, and
what is next. `dx-plan.md` remains the source for each item's work and acceptance; this page records
only state and evidence. It replaces the order table in `handover.md` while the work is in flight and
collapses into `README.md` when wave 4 lands (`dx-plan.md` §9).

Branch: `docs/verification-dx`, local only. Commits are not pushed. `main` is untouched.

**Reading the status:** `done` means the item's acceptance was met and verified. `done (acceptance
missed)` means the code landed and the stated target was measured against it, with the gap named.
`blocked` names the one thing that unblocks it. `todo` is ready to start. `declined` is closed by
decision, with the reason in `dx-plan.md` §6.

## 1. Waves

| Wave | Item | Status | Evidence | Note |
|---|---|---|---|---|
| 0 | Gate-report recovery | **done** | `45bb79b6` | `scripts/gate/recovery/` holds the three compiled artifacts; delete when C1 lands its source. |
| 0 | **A0a** outcome guard, observe only | **done** | `9c6105df` | Hash of every gate file before/after a tool call; prints out-of-band changes. ~27 ms per call (13–14 ms per phase). |
| 0 | A0a observation window | **no observation recorded** | — | Needs sessions started after `9c6105df`. This Pi process still runs the old extension. |
| 0 | **A0b** flip the guard to ask + M6 tests | **blocked** | — | On the two-day observation; then a one-git-call redesign to reach the ≤ 10 ms target, and one test per M6 row. |
| 1 | **T0** ambient-timer rule | **done** | `10de67c5` | 248 sites in 177 files frozen, expiring 2027-05-31; new, raised, lowered, expired and malformed entries fail. Closes **C-03**. |
| 1 | **T1** guidance at the violation | **done** | `10de67c5` | Carried by the rule's diagnostic; no comment lint, no `AGENTS.md` prose. |
| 1 | **P1** clean-checkout preflight | **done** | `0430649f` | 1,468 TS2307 lines → one line naming `npm run build:runtime`. Closes **C-02**. |
| 1 | **A1** idle stop < 1 s | **done** | `7e795dce` | Clean tree 16.0 s → **0.371–0.417 s** with the marker; cold clean 9.15 s; marker invalidates on HEAD, lockfile, Node or missing dist. |
| 1 | **A2** type programs 3 at a time | **done (acceptance missed)** | `7e795dce` | Warm 15.1 s → **8.3–8.4 s**, target ≤ 8 s; the root program alone is 7.06 s. Decision pending: accept the floor or split the root program. |
| 1 | **A3** ESLint off the edit path | **done** | `9e63a504` | Edit round trip 2.30 s → **0.46 s**; stop and commit still refuse a lint finding. |
| 1 | **A5** timing ratchet | **done** | `cbf31ced` | `occurrencesMax: 1102`; entries equal the tree; new entry paid by lowering another; below-count and stale entries fail. |
| 1 | **D2-D** prompt shows the guarded diff stat | **done** | `f31e8b23` | Every guarded file the call touches, with its lines; a patch lists each file; a file with no change text is named without numbers. |
| 2 | **F0** no build during install | **blocked** | install-script audit | `npm ci --ignore-scripts` also skips dependency install scripts: node-pty's Linux install is the only source of its spawn helper, and onnxruntime-node's postinstall fetches binaries. F0's acceptance is a CI log and a broken install would block every PR; needs one CI run or an explicit `npm rebuild` audit first. |
| 2 | **F4** `policy` + `static` one job | **done** | `check.yml` (`policy` runs `--checks=desktop`; `static` is gone); `releaseStatus`/`checkShards`/tests | One install, one compiler program; the aggregates no longer expect a static job. Wall clock gain 0, runner-minutes saved. |
| 2 | **F6** cache both lockfiles | **done** | `check.yml` `cache-dependency-path` on all three installing jobs; pinned by `releaseWorkflows.test.ts` | Both lockfiles are hashed, so the studio install is cache-served; wall clock gain ~0.3 min on a shard. |
| 2 | **F7** classify job for docs PRs | **blocked** | branch-protection settings | The required-check set lives in GitHub branch protection, which the API refuses here, and the short-circuit needs one PR run to verify. |
| 2 | **F3** build once per platform | **ready (may not help the clock)** | baseline §5 | Each shard builds ~60 s inside its gate step; a separate build job is serial before the shards, so it saves runner-minutes and may cost wall-clock minutes. Decide after F1. |
| 3 | **C1** gate report source + `--report` | **done** | `scripts/gate/gateReport.ts`, `test/scripts/gate/gateReport.test.ts`; `npm test -- gateReport --report=/tmp/gate-report.json` wrote and parsed an 8-stage report | Recovery deleted; the parse test pins every malformed shape and bound, and a skipped stage round-trips as `skipped`. C-04's recovery is done; its recurrence guard is still a decision. |
| 3 | **C2** upload the report | **ready** | — | C1 and CI access are in place; `check.yml` gains an upload and a job-summary line. Gate file, session-approved. |
| 3 | **N1** nightly real-app run | **blocked** | — | On C1 and D5's owner. |
| 3 | **Q1** revert rate + one behaviour | **ready** | — | C1 supplies the duration half; `gh` supplies the revert rate. A report, never a gate. |
| 4 | **F1** duration-balanced shards | **done (model)** | `scripts/gate/shardPlan.json`, `scripts/gate/shardPlan.ts`, `test/scripts/gate/shardPlan.test.ts` | 1,606 suites from Check 46670882800's four Linux shard logs (10 local suites unmeasured, hash fallback); modeled phase 261.6–261.7 s per shard (0.0% imbalance), alone per shard 2/3/3/3, the two longest apart. Regeneration is `node dist/scripts/gate/shardPlan.js --report=<reports> --write`; the next CI run is the wall-clock comparison. |
| 4 | **B1** `--affected` selector | **todo** | — | Wave 4; needs the module graph. |
| 4 | **B2** graph cache | **todo** | — | After B1. |
| 4 | **B3** `reads:` floor | **todo** | — | After B1; floor pinned by a test. |
| 4 | **V1** `npm run verify --feature=` | **blocked** | — | On M1. |
| 4 | **M1** five-journey map | **todo** | — | Prerequisite for V1. |
| 5 | **D4** one tolerated-failure ledger | **ready** | — | C1's report supplies the observations; the ledger is a decision plus a mechanism. |
| 5 | **F5** drop macOS from Studio verify | **done** | `check.yml` Studio matrix; `STUDIO_OPERATING_SYSTEMS`/`studioJobsFor`; `checkShards`/`checkJobProblems` updated | One matrix entry gone; Windows keeps the 18 CRLF/`win32` suites. The macOS aggregate expects no Studio job and says so. |
| 5 | **F2** Desktop platforms per PR | **done** | `check.yml` shard matrix; `checkShards --event`; `shardOperatingSystemsFor` | A pull request runs Linux and Windows shards; the matrix leaves macOS out and `test (macos-latest)` reports why. A push to main still runs all three; the tag proof (`checkJobProblems`) still requires every shard. |
| 6 | **E1** issue template | **todo** | — | S; independent. |
| 7 | **P1** gate heartbeat and phase timings | **done** | `scripts/gate/progress.ts`, `test/scripts/gate/progress.test.ts`; the gate prints a line every 20 s and each phase's duration | No trust change. A silent phase is now distinguishable from a hung one; the static phase also prints its own total. |
| 7 | **P6** feature-branch push runs the fast checks | **done** | `scripts/policy/pushChecks.mts`, `test/scripts/policy/pushChecks.test.ts`; AGENTS and `docs/enforcement.md` | A branch push compiles and runs `check:local --types` (~65 s); `main` and tags keep the full gate, marker and tag proof. The pull request's CI runs the full gate on the commit; this is the end-to-end path. |
| 7 | **P2** docs-only push fast path | **blocked** | — | On D6; a docs commit would push in ≤ 7 min instead of ~21. |
| 7 | **P3** overlap static checks with suites | **todo** | — | Safe; ~5 min off the push gate. |
| 7 | **P4** local shard orchestrator | **todo** | — | ~11 min; needs the cross-shard shared-state audit (ports, fixtures, Electron). |
| 7 | **P5** affected-suite selection at push | **blocked** | — | On B1/B2 and D6; the only option that makes a code push minutes. |
| 6 | **B5** advisory shape report | **todo** | — | S; independent. |
| — | A4 grants | **declined** | `dx-decisions.md` §4 | Batched prompt first (D2-D, done); grants only if a policy-heavy week repeats. |
| — | A6 source-text suites | **declined** | `dx-plan.md` §6 | Convert one area per rule when a measure exists; no speed claim. |
| — | C3 feature map as a policy test | **declined** | `dx-plan.md` §6 | M1 is the map V1 needs; the folder-coverage test stays rejected. |
| — | C4 `Verified:` stamps | **declined** | `dx-plan.md` §6 | The gate report holds what they would index. |
| — | D1 blocking test-integrity, D2 CODEOWNERS, D3 `Check-change:` | **declined** | `dx-plan.md` §6 | Infeasible or unevidenced; A0 closes the hole they covered. |
| — | E2 PR template, E3 labels | **declined** | `dx-plan.md` §6 | Paperwork on every pull request. |

## 2. Decisions

| # | Decision | Status | Note |
|---|---|---|---|
| D1 | Tool-call guard: snapshot, **ask**, deny nothing | **settled** | Confirmed by the owner; A0b still waits for the observation. |
| D2 | Grants: none now; batch the prompt and show the diff | **settled, done** | D2-D landed; intent grants not proposed. |
| D3 | Studio verify: drop macOS, keep Linux + Windows | **settled — D** | Approved 2026-12-02; `check.yml`'s Studio matrix and `studioJobsFor` in `releaseStatus.mts` carry it. |
| D4 | Desktop per PR: Linux + Windows; macOS on `main` and nightly | **settled — C** | Approved 2026-12-02, after F1; the shard matrix expression and `checkShards`'s `--event` carry it. macOS on a nightly awaits N1. |
| D5 | Owner of the p99 tail and the red nightly | **open** | N1 needs a name before it lands. |
| D6 | May the local push marker certify a partial proof (docs-only or affected suites)? | **settled yes** | P6 landed; P2/P5 make the local proof cheap now that a branch push already leaves the full gate to CI. |
| D7 | Is Windows Studio on every PR worth 16.7 min? | **open** | After the first PR run; a D3 revisit. |
| D8 | Target for a code push | **open** | Sets P4/P5 acceptance; for example ≤ 10 min. |
| — | A2 acceptance: 8.4 s vs ≤ 8 s | **open** | Accept the machine's floor, or split the root program as a separate item. |

## 3. Corrections ledger

| Entry | Class | Status |
|---|---|---|
| C-01 | A gate file changed by a command that names no file | **open** — A0a observes, A0b closes it. |
| C-02 | A fresh checkout reports type errors that are not code defects | **closed** — P1 preflight, pinned by `test/scripts/policy/distPreflight.test.ts`. |
| C-03 | An ambient timer with a comment justifying it | **closed** — `stacki/no-ambient-timer`; 248/177 frozen until 2027-05-31. |
| C-04 | The gate report existed only as a compiled artifact | **open** — recovery landed in `scripts/gate/gateReport.ts` with its parse test; the class is still unguarded (a guard is a new blocking step). |
| C-05 | A soak skips and the run records a pass | **open** — N1 and V1 are its mechanism. |

## 4. Loop numbers

| Measure | Before | Now | Source |
|---|---|---|---|
| `check:changed`, clean tree, marker | 16.0 s | **0.371–0.417 s** | A1 |
| `check:changed`, clean tree, no marker | 16.0 s | **9.15 s** | A1 + A2 |
| Seven type programs, warm | 15.1–15.2 s | **8.3–8.4 s** (target ≤ 8) | A2 |
| Post-tool round trip, one file | 2.30 s (ESLint 1.93 s of it) | **0.46 s** | A3 |
| Clean checkout without `dist/` | 1,468 TS2307 lines | **1 line, 0 TS2307** | P1 |
| Test-timing allowlist | 1,102 sites, below-count a note | **1,102, exact; below-count fails** | A5 |
| Ambient timers in feature code | 565 claimed, 248 measured | **248 frozen; new fails** | T0 |
| Gate-file prompt | path + generic reason | **path + `+48 −3`** | D2-D |

## 5. CI baseline

`Check` on `main`, run **46670882800**, 2026-12-01, success. Captured with `gh run view --json jobs`;
the same query after wave 2 is the comparison.

| Measure | Value |
|---|---|
| Wall clock | **26.1 min**, 20 job instances, **191 job-minutes** (7.3 jobs in flight on average) |
| First job start | +0.1 min |
| **macOS shards' queue** | **+10.1 min**, all four at once (Studio macOS started at +0.1) |
| Shard job time, Linux | 7.0–9.0 min |
| Shard job time, Windows | 11.6–16.5 min |
| Shard job time, macOS | 12.5–15.5 min (queue excluded) |
| Studio verify | Ubuntu 8.2, macOS 15.3, Windows 16.7 min |
| `policy` / `test static` | 4.2 / 6.8 min |
| `npm ci` | 0.8–1.6 min per job, ~42 s of it the `postinstall` build |
| Build inside a shard's gate step | ~60 s (contracts 14.8 s, web 26.8 s, electron 15.7 s, scripts 1.4 s, morph 0.9 s) |
| Last job | macOS shard 2/4 at 25:35, then the aggregate 0.2 min |

**Diagnosis.** The run is not install- or build-bound: those are ~2 min in a 12–16 min job. It is
**macOS queue (10.1 min) plus the slowest macOS shard (15.5 min)** that set the clock. The last job is
a macOS shard; the aggregate only waits for it.

The same day, a red `main` run (46874150572) had macOS shard 1/4 **cancelled** after 15:02 of job time
(the shard job sets no `timeout-minutes`; the runner went away), which failed `test (macos)` with no
suite named — the case C2 exists for. A red PR run (46923598688) failed on Windows shard 2/4 at
`electron/handlers/projectScale` (`assets:list ... without a cap`), 421/422 suites, and its log does
name the suite.

**Order the measurements imply**

1. **F5** (Studio macOS off): 15 job-minutes and one macOS runner freed during the queue; S, but a
   release-contract decision (D3).
2. **F2** (macOS shards on `main`/nightly, not PRs): removes 10.1 min of queue and 12.5–15.5 min of
   shard from every PR; 6 job instances fewer; after F1 (D4).
3. **C1 → F1**: C1 is the prerequisite for per-suite durations; F1 trims the 3–5 min shard spread.
4. **F0, F4, F6, F7**: runner-minute hygiene (~26 job-minutes a run); they do not move the wall clock.
5. **F3**: likely wall-clock negative until the build is shared without a serial job; reconsider after F1.

## 6. Next

1. **The push gate is the next local problem** (`push-gate.md`): 21 min measured for 1,617 suites, and
   the marker only proves an identical tree. P1 is safe now; D6 decides whether P2/P5 (partial proof)
   or P3/P4 (full proof, faster) comes next.
2. **One push with the old gate** opens the throwaway PR and measures F5/F2/F4/F6/F1 in CI; C2 then
   supplies the per-platform durations for F1's Windows half and the D7 call.
3. **F0 and F7 need a CI run or a settings decision.** F0's `--ignore-scripts` changes dependency
   installs (node-pty, onnxruntime-node), and F7 changes which checks a docs PR satisfies; neither can
   be verified from this local branch. F3 needs its call (a serial build job may cost wall clock).
4. **Start the A0a observation**: a fresh Pi/Claude/Codex session loads the new guard. Two days without
   an unexplained line, then A0b (with the ≤ 10 ms redesign and the M6 test matrix).
5. Answer the A2 acceptance call (accept 8.4 s or split the root program). D5 (nightly owner) still
   blocks N1.
