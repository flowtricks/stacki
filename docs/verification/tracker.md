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
| 2 | **F0** no build during install | **blocked** | — | On one CI run's job timings (`gh run view --json jobs`); `gh` is not installed here. |
| 2 | **F4** `policy` + `static` one job | **blocked** | — | Same CI baseline. |
| 2 | **F6** cache both lockfiles | **blocked** | — | Same CI baseline. |
| 2 | **F7** classify job for docs PRs | **blocked** | — | Same CI baseline. |
| 2 | **F3** build once per platform | **blocked** | — | Same CI baseline. |
| 3 | **C1** gate report source + `--report` | **todo (ready)** | — | Recovery is durable; self-contained; unblocks F1, D4, N1 and Q1. Scheduled in wave 3, can be pulled forward. |
| 3 | **C2** upload the report | **blocked** | — | On C1 and CI access. |
| 3 | **N1** nightly real-app run | **blocked** | — | On C1 and D5's owner. |
| 3 | **Q1** revert rate + one behaviour | **blocked** | — | On C1. |
| 4 | **F1** duration-balanced shards | **blocked** | — | On C1's per-suite durations. |
| 4 | **B1** `--affected` selector | **todo** | — | Wave 4; needs the module graph. |
| 4 | **B2** graph cache | **todo** | — | After B1. |
| 4 | **B3** `reads:` floor | **todo** | — | After B1; floor pinned by a test. |
| 4 | **V1** `npm run verify --feature=` | **blocked** | — | On M1. |
| 4 | **M1** five-journey map | **todo** | — | Prerequisite for V1. |
| 5 | **D4** one tolerated-failure ledger | **blocked** | — | On C1's report. |
| 5 | **F5** drop macOS from Studio verify | **blocked** | — | On D3. Release contract. |
| 5 | **F2** Desktop platforms per PR | **blocked** | — | On D4 and F1. Release contract. |
| 6 | **E1** issue template | **todo** | — | S; independent. |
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
| D3 | Studio verify: drop macOS, keep Linux + Windows | **open** | Release contract; needs the owner's written call in `dx-decisions.md`. |
| D4 | Desktop per PR: Linux + Windows; macOS on `main` and nightly | **open** | Needs D3-style decision and F1 first. |
| D5 | Owner of the p99 tail and the red nightly | **open** | N1 needs a name before it lands. |
| — | A2 acceptance: 8.4 s vs ≤ 8 s | **open** | Accept the machine's floor, or split the root program as a separate item. |

## 3. Corrections ledger

| Entry | Class | Status |
|---|---|---|
| C-01 | A gate file changed by a command that names no file | **open** — A0a observes, A0b closes it. |
| C-02 | A fresh checkout reports type errors that are not code defects | **closed** — P1 preflight, pinned by `test/scripts/policy/distPreflight.test.ts`. |
| C-03 | An ambient timer with a comment justifying it | **closed** — `stacki/no-ambient-timer`; 248/177 frozen until 2027-05-31. |
| C-04 | The gate report existed only as a compiled artifact | **open** — recovery is durable in `scripts/gate/recovery/`; C1 adds the source and parse test. |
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

## 5. Next

1. **Start the A0a observation**: a fresh Pi/Claude/Codex session loads the new guard. Two days without
   an unexplained line, then A0b (with the ≤ 10 ms redesign and the M6 test matrix).
2. **C1**, if the wave order is relaxed: it is self-contained and unblocks four items.
3. **One CI run's timings**, if `gh` becomes available: wave 2 stays blocked until then.
4. Answer the open decisions above (A2 acceptance is the cheapest).
