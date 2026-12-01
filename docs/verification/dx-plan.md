# DX implementation plan

**Status: proposal for approval.** This is the execution plan for `dx-review.md`; that page holds the evidence and the argument, this one holds the order. Nothing here is built. Every item that touches a gate file needs a human's approval (`docs/enforcement.md`, "The gate files"), and the items marked **release contract** change what a pull request is required to prove — those need an explicit decision, not a review.

**Effort** is agent-days, rough: `S` under half a day, `M` a day, `L` two to three days.

## 1. The plan on one screen

| Wave | Goal | Items | Effort | Ships as |
|---|---|---|---|---|
| **0** | Close the hole | A0 | S | 1 PR, observe for two days, then enforce |
| **1** | Remove local waste | A1, A2, A3, A5, D2-D | M | 1 PR |
| **2** | Remove CI waste | F0, F4, F6, F7, F3 | M | 1 PR |
| **3** | Make evidence exist | C1, C2, D3 (observe) | M | 1 PR |
| **4** | The two big levers | F1, then B1+B2+B3 | L | 2 PRs |
| **5** | Oversight that is worth the prompt | D1, D2 | M | 1 PR + 1 GitHub setting |
| **6** | Contract decisions | F5 (drop macOS), then F2 (Linux + Windows) | M | 2 PRs, owner decision first |
| **7** | Intake and depth | C3, C4, E1–E3, B5, D4, A4-intent | L | as capacity allows |

Wave 0 goes first because it is the only item that closes a hole with a recorded incident history. Waves 1–3 are waste removal and instrumentation: nothing that spends oversight, nothing that needs a decision. Wave 4 is where the loop becomes fast. Wave 5 is where the prompt stops being a speed bump. Waves 6–7 are optional in the sense that the loop is usable without them.

## 2. Wave detail

### Wave 0 — close the hole (A0)

| Item | Work | Acceptance | Gate file |
|---|---|---|---|
| A0a | Snapshot the 51 guarded files around every tool call; **print** the guarded files a command changed outside the edit's declared paths. No refusal. | Two days of agent sessions show zero false positives, or the false positives are understood. | `scripts/agent/hook.mts`, `.pi/…`, `.claude/settings.json`, `.codex/hooks.json` |
| A0b | Flip the same code to `ask`, naming the files and the diff stat. | Each command in the M6 table prompts; `git checkout -- src/app/App.tsx` stays silent; a guarded file cannot change through any command without a prompt. Cost ≤ 10 ms per call. | same |

Tests: `test/scripts/agent/agentPolicy.test.ts` gains one case per M6 row plus the "specific non-gate file still passes" case.

**Chicken and egg:** A0 edits gate files, so an agent implementing it hits the prompt A0 exists to improve. Either the human makes this one change, or the session starts with `STACKI_ALLOW_POLICY_EDITS=1`.

### Wave 1 — local waste (A1, A2, A3, A5)

| Item | Work | Acceptance |
|---|---|---|
| A1 | Stop hook returns in under a second when nothing changed since the last passing stop on this HEAD. | `check:changed` on a clean tree **< 1 s** (now 18.7 s); `check:local` unchanged. |
| A2 | Run the seven `tsc` programs with bounded concurrency (3), first failure wins. | Warm 7-project check ≤ 8 s (now 15.2 s); no growth in peak memory beyond the existing child bound. |
| A3 | Post-tool keeps Prettier + the policy scan; ESLint moves to the stop boundary over the change set. | Edit round trip ≤ 2 s (now 8.5 s+); the stop hook still refuses on any lint finding. |
| A5 | Timing allowlist becomes a ratchet: a total ceiling that only falls, per-file counts that may fall but not rise, one review date on the file. | A new fixed pause fails; a lower count in the same commit passes; the ceiling starts at 1,102 and is only ever edited down. |
| D2-D | The tool-call prompt shows the guarded file's diff stat and the whole guarded set for that call, not just a path. No grant. | A five-file policy task still prompts five times, but each prompt shows `+48 −3` and every guarded file the call touched. |

A1–A3 and D2-D change `scripts/policy/checks.mts` and `scripts/agent/hook.mts`; A5 changes `scripts/gate/`. One PR is fine: they share a reviewer and a story.

### Wave 2 — CI waste (F0, F4, F6, F7, F3)

| Item | Work | Acceptance |
|---|---|---|
| F0 | CI installs with `npm ci --ignore-scripts`, then the steps a job needs; builds happen once, explicitly. | A job log shows one build, not two; a compile error no longer fails a step called "install". |
| F4 | `policy` and `static` become one Linux job. | One install fewer, one job fewer, no compiler program twice. |
| F6 | `setup-node` caches `studio/package-lock.json` too. | Warm install is cache-served on all three platforms. |
| F7 | A classify job so a docs-only PR runs one job, with the required `test (<os>)` checks short-circuited green. | A README PR finishes in ~1 min and satisfies branch protection. |
| F3 | One `build` job per platform uploads `dist`; its four shards restore it. | A shard log shows the restore, not `build:clean`; a restored tree that does not match the commit fails loudly. |

Measure first, and record the result in the PR: one `gh run view <id> --json jobs` before the change, one after. F3 rides with F0 only if the artifact plumbing is a day; otherwise it splits into its own PR. **If the timings show the laggard is the last shard rather than install and build, swap this wave with wave 4's F1** — the plan is ordered by expected gain, and that one measurement can invert the order.

### Wave 3 — make evidence exist (C1, C2, D3 observe)

| Item | Work | Acceptance |
|---|---|---|
| C1 | Rebuild `scripts/gate/gateReport.ts` from `dist/scripts/gate/gateReport.js` + `.d.ts` (kept in `/tmp/stacki-gate-report-recovery`), wire `--report=<path>`, add the parse test. | A report is written and parses; each malformed shape and each bound has a test; a clean build's file list matches the source tree. |
| C2 | Upload the report from `check.yml`; link it in the job summary. | A red job names the failing suite, its duration, its output tail, and the reproducing command. |
| D3 | `commit-msg` parses and prints `Check-change:` when the diff touches a protected path. **Print only.** | A silent test deletion becomes a visible line. Nothing blocks. |

C1 is the item that unblocks F1 (durations) and every later measurement. It also removes the work-loss defect in `dx-review.md` §3.

### Wave 4 — the two big levers (F1, then B1+B2+B3)

| Item | Work | Acceptance |
|---|---|---|
| F1 | Shard assignment from the gate report's per-suite durations (greedy longest-first, stable tiebreak), hash as the fallback. | Slowest shard within 15% of the mean; no shard carries more than three `alone` suites and the two longest are apart; the property test still holds. |
| B1 | `npm test -- --affected[=<ref>]`: module graph, transitive closure, reason per suite, unknown → everything. | A change to `src/features/style/panelField.ts` names its suites and their reasons, in ≤ 90 s. |
| B2 | Graph cache under `node_modules/.cache`, keyed by content hash. | Warm graph ≤ 2 s; a corrupt cache selects everything. |
| B3 | `reads:` declarations in `testSuites.ts`; a measured always-run floor that only shrinks. | The floor is printed and pinned by a test; changing `docs/**` selects nothing. |

B1 ships **beside** a complete CI. It does not change what a push requires.

### Wave 5 — oversight worth the prompt (D1, D2)

| Item | Work | Acceptance |
|---|---|---|
| D1 | `test-integrity` in observe: removed test titles, new `.skip`/`.only`, new or raised allowlist entries, against the merge base. | A PR deleting a test prints the title and the file. Nothing blocks. |
| D2 | Required CODEOWNERS review for the protected paths. | A PR touching `scripts/gate/` cannot merge without the owner. A GitHub setting, not a file. |

The intent grant (`A4` in `dx-review.md`) is not in this wave: `dx-decisions.md` D2 found it costs a day to save one prompt per policy task, and a policy task is about 1% of commits. It waits in wave 7 for two observations of a policy-heavy week.

### Wave 6 — contract decisions (F5, then F2)

F5 first, in its simplest form: **drop macOS from Studio's verify and keep Linux and Windows** (`dx-decisions.md` D3). No event-dependent logic, one matrix entry, and the platform with a recorded product defect stays covered.

F2 second, as **Linux + Windows on a PR, macOS on `main` and nightly** (D4), and only after wave 4 has run affected selection on `main` for two weeks with no missed edge. Both change `assessShards`, so both need the owner's written decision and an entry in `decisions.md`.

### Wave 7 — intake and depth

C3 (five-journey feature map), C4 (`Verified:` stamps), E1–E3 (issue and PR templates, risk labels), B5 (advisory shape report), D4 (one debt schema, 90-day ceiling). Ordered by capacity, not by dependency.

## 3. Gates between waves

Each gate is a measurement, not a feeling. If a gate fails, fix the wave; do not start the next one.

| After | Gate | Command |
|---|---|---|
| 0 | Zero unexplained `A0b` prompts over two days | the session logs; escalate to A0a if noisy |
| 1 | Idle stop < 1 s; edit round trip ≤ 2 s; `check:local` still green | `npm run check:changed`, `npm run check:local` |
| 2 | PR wall clock down, and no job slower than before | `gh run view <id> --json jobs`, before and after |
| 3 | A report exists and parses; durations available per suite | `npm test -- --report=/tmp/r.json` |
| 4 | Affected selection's verdicts match a full run on `main`, 10 commits running | two runs on the same commit, compared |
| 5 | No legitimate gate edit has needed a second prompt; zero unexplained integrity warnings | the session logs, one week |
| 6 | PR loop p95 ≤ 10 min for a code PR | `gh run list --json databaseId,createdAt,updatedAt` |

## 4. What blocks what

- **A0 before A4.** A grant without an outcome check buys comfort by deleting oversight.
- **D1/D3 before A4.** The same reason, one level up: the diff has to be the judge.
- **C1 before F1.** Shard balance needs per-suite durations.
- **B1 before F2.** A PR that runs less is only safe when the selection is proven.
- **F0/F4/F6/F7 before F3** in practice: if the install is already building twice, an artifact job saves less than it costs to build.
- **Wave 1–3 before everything else.** They are waste and instrumentation; no decision is needed and every later measurement improves.

## 5. Decisions needed, and when

Each is compared in [`dx-decisions.md`](./dx-decisions.md): options, criteria, a recommendation, and what would reverse it. This table is the status.

| Decision | Blocks | Recommendation | Status |
|---|---|---|---|
| What the tool-call guard asks and denies | Wave 0 | Snapshot, then **ask**; deny nothing | pending acceptance |
| Grants, or a better prompt | Wave 1 / 7 | The batched prompt in wave 1; intent grants only after evidence | pending acceptance |
| Which platforms run Studio's verify | Wave 6 | **Drop macOS**, keep Linux + Windows | pending acceptance |
| Which platforms run Desktop's suites per PR | Wave 6 | **Linux + Windows**, macOS on `main`, after F1 | pending acceptance |
| Who owns the p99 > 40 s tail | Wave 4 | A bounded nightly issue queue, area-assigned | pending acceptance |

## 6. Deferred, and what would pull it back

| Deferred | Why now | Pull it back when |
|---|---|---|
| The real-app soak in the PR loop | It is the most expensive and most timing-sensitive oracle; the loop is not ready to pay for it | waves 0–3 are done and the PR p95 is under 10 min |
| A6 (source-text suites) | Judgment, not measurement; no incident points at it | a real defect is missed because a source-text suite passed |
| Defect injection and mutation testing | They measure the checks; the checks are not yet cheap enough to be worth measuring | waves 0–5 are done |
| Full feature map (31 areas) | Five journeys prove the format; thirty-one is a backlog | the five are green for a month |
| B4 (local pre-push runs the affected set) | It changes a local safety net for speed | F2 is decided, or the selector has a track record |
| Approval grants (A4) | `dx-decisions.md` D2: one prompt saved per policy task, and policy tasks are ~1% of commits | two observations of a policy-heavy week, and the batched prompt still costing more than it explains |
| Any length, density or complexity gate | `dx-review.md` §6: a complexity threshold fights the exhaustive-switch idiom this repo requires | never as a threshold; B5 as an advisory report |

## 7. First week, concretely

1. Decision on A0's ask-or-deny.
2. Land A0a (observe), run agent sessions for two days, read the printed lines.
3. Land A0b (ask), with the M6 cases in `agentPolicy.test.ts`.
4. Capture the baseline for wave 2 while waiting: `npm run check:changed` on a clean tree, and one `gh run view <id> --json jobs`.
5. If the two days are quiet, start wave 1 (A1–A3, A5) in the same week.

## 8. Definition of done

The plan is done when all of these are true together, and each is measured by a gate above:

- an agent's idle turn costs under a second and an edit under two;
- a typical change runs a known, named subset of suites in under 90 seconds locally;
- a pull request finishes in 10 minutes with the same coverage it has today;
- a red job says which suite failed, how long it took and the command that reproduces it;
- weakening a check requires a trailer and an owner's review, and the diff shows it;
- the approval prompt fires once per change, with the files and the diff stat attached.

## 9. Debt this plan accepts

- **DEBT: the always-run floor (~150 suites) in B3 stays larger than ideal** — declaring `reads:` for every suite is a separate, unglamorous sweep — `shrink it as each fixture-reading suite declares its paths; pin the floor with a test so it cannot grow`.
- **DEBT: A0 is a snapshot, not a sandbox** — a command that changes a guarded file and reverts it inside one call leaves no trace — accept the gap; `scripts/agent/core.mts` already says the hooks are guard rails, and CI remains the gate.
- **DEBT: F1's duration data comes from one platform** — a suite that is slow only on Windows will unbalance a Windows shard — `regenerate the assignment from per-platform durations once C1 has run on all three for a week`.
