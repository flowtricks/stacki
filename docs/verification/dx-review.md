# DX review: make the loop cheap enough to use

**Status: proposal for review.** This reviews the lean plan in [`README.md`](./README.md) against the tree as it is now, measures what the current loop costs, and proposes what to build first. It adds no gate, and every item here is measured against the maintainer's ground rule — **no new required step for a contributor, and no new blocking CI job** (`README.md`). Every item that would change a gate file says so and needs a human's approval (`docs/enforcement.md`, "The gate files"). The execution order is in [`dx-plan.md`](./dx-plan.md) and the open calls are compared in [`dx-decisions.md`](./dx-decisions.md); this page is the evidence for both.

**Why this document exists.** The lean plan is right about where the verification gap is and right to cut the paperwork. It is silent on two things the tree can show: what the loop costs the person or agent using it today, and whether the guard that replaced the removed checks actually holds. A check nobody runs is not a check; a check that costs nine seconds per edit teaches agents to batch edits and stop reading the findings.

## 0. The goals

Four, from the talk this repository's verification work is derived from, in the order they bind:

1. **A correction is never repeated.** Every recurring mistake leaves a mechanism — an API that cannot express it, a type, a lint, a test — whose message names the root cause; and the old copies are deleted. Prose is the last resort, not the first. The unit is an entry in [`corrections.md`](./corrections.md).
2. **The agent can show behaviour, not just a diff.** One reusable driver per feature, an artifact per class of change, and the run is the evidence a reviewer looks at.
3. **A request in user words reaches the right feature.** "The thing in the left sidebar" resolves to a feature id, a path a person takes to reach it, and what proves it works.
4. **Verification is the cheap default.** Fast enough that running the check costs less than skipping it. This is where every loop item lives, and it is subordinate to the three above.

Two properties are **prerequisites, not goals**: the signal must be honest (a skip is not a pass, a guard guards, a check cannot be quietly weakened), and the loop must be cheap enough to complete. The rest of this page measures the second; §2 checks the first against the lean plan's claims.

**The ordering rule.** Removing pure waste ships first. Anything that trades oversight for speed ships last, and only with the check that replaces the oversight. Two items failed that test and were reordered:

- **Grants cannot precede a diff-level check.** A grant turns N blind prompts into no oversight at all.
- **Affected selection and "a PR runs less" must not ship together.** Each one means "we did not run it"; stacked, a missed edge is invisible until `main`.

Two of the findings below are not about speed, and both are cheap to fix: the per-tool-call gate protects file *names*, not the state of the tree (M6), and the approval prompt carries no information about the change (M1). Those two, not the shard balance, are what let a sweep land.

## 1. What I measured

One machine, Linux, 16 cores, Node 26.13, warm `node_modules`, 30 Nov 2026. Absolute numbers differ from a laptop; the ratios are the point.

| Command | What it costs | Note |
|---|---|---|
| `npm run check:changed` (nothing changed) | **18.7 s** | Runs all seven `tsc` programs for nothing |
| `npm run check:changed` (one file changed, `shared/`) | **134.1 s** | ESLint on one file plus a full dependent type check |
| ESLint, one file, type-aware, no cache | **8.5 s** | The agent post-tool hook, per edited file |
| Prettier, one file | 0.16 s | |
| Policy scan, whole tree | 1.6 s | |
| ESLint, whole tree | **176.4 s** | |
| `tsc`, seven projects | 72.5 s cold, **15.2 s warm** | |
| Prettier, whole tree (content cache) | 20.2 s | |
| `npm test -- <one suite>` | **7.0 s** | 0.6 s of it is the suite; the rest is the build chain |
| `npm test -- renderer/ui` (65 suites) | 44.7 s | 23.2 s of suites |
| Full suite set, non-Electron (sample of 243) | 1,458 suites, mean 1.92 s, p50 0.64 s, p90 3.2 s, p99 43 s, max 61 s | 46.6 min serial, ≈5.8 min at 8 jobs |
| Suite inventory | 1,590 (`electron` 400, `renderer` 927, `shared` 200, `scripts` 50, `simulator` 13), 127 start Electron, 11 run alone | |
| Files behind the per-edit human prompt | **51** | `scripts/agent/core.mts`, `POLICY_PATTERNS` |
| `test-timing` allowlist | **299 entries, 292 files, 1,102 allowed occurrences** | 295 of the 299 expire 2027-05-18 |
| Clean build chain (`build:runtime`) | **33 s** | What each of the 12 CI shard jobs runs, alone |
| Renderer bundle (`vite build`) | 16 s | |
| `dist/` the shards need | **112 MB** | renderer 48 MB, shared 50 MB, electron 12 MB |
| PR CI (`Check`) | **20–30 min**, observed by the owner | 20 job instances, 17 of them install and 12 of them clean-build |

Three of these numbers explain most of the complaints:

1. **The per-edit gate is the expensive one, and it buys the least.** 8.5 s per edit for a type-aware lint whose verdict depends on the whole program anyway. An agent making twenty edits in a refactor spends about three minutes waiting on this, interleaved with its own work, and the findings it collects are the ones the stop boundary would produce once, cheaper, with the whole change visible.
2. **The per-turn gate re-answers the same question.** 18.7 s when nothing changed; 134 s for one change in a widely imported module — and it may run three times for the same findings (`stopContinuationsMax`).
3. **The right test is already cheap and unreachable.** `npm test -- <suite>` is 7 s. The information missing is not speed; it is *which suite*. With 1,590 candidates and no mapping from changed path to suite, the agent's real choice is "everything" (tens of minutes) or "nothing".
4. **The pull-request wall clock is one unbalanced shard, not the sum.** `--shard` assigns suites by a stable hash of their path (`testShard.ts`), so the four shards are equal by count and unequal by cost: shard 3 of 4 holds **419 suites and 5 of the 11 `alone` suites** (two Design-mode soaks, the screen-recording soak, `astroEditorScale`, `selectorWell`), shard 2 holds 3, shard 1 holds 1. `alone` suites run one at a time after the pool, so their durations add directly to that shard's clock, and `test (<os>)` requires **every** shard green. The slowest shard is the PR wait.

## 2. The lean plan, claim by claim

The maintainer replaced the eight-document package with one page and a ground rule: **no new required step for a contributor, and no new blocking CI job.** That rule is right, and most of the cuts are right. I checked each claim against the tree.

| Claim in `README.md` | Verdict | Evidence |
|---|---|---|
| "The static gate is strong; the weak spot is the real app" | **Holds** | 1,590 suites plus `tsc`, ESLint, Prettier, the scan, the adapter ratchet and `test-timing`; the real-app suites are the ones that do not run. |
| "The Style-panel soak is opt-in behind `STACKI_SOAK`" | **Holds** | `stylePanelSoak.test.js` prints `# skip …` and returns when the variable is unset. |
| "The Design-mode soaks skip on a clean CI runner (the fixture's `node_modules` is not installed)" | **Holds, and it is worse than stated** | `soakUnavailableReason()` needs `studio/test/fixtures/site/node_modules/astro` and `dist/electron/main.js`; `check.yml` never installs the 453 MB fixture. `designModeSoak` *also* requires `darwin`, so on Linux it skips unconditionally. A skip is a pass: the suite prints one line and returns. |
| "A passing run leaves no record of what was exercised" | **Holds** | `runTests.ts` prints; it writes nothing. `dist/scripts/gate/gateReport.js` is a complete report implementation with no source file in git — the intent existed and was lost. |
| "Clean checkout just works: `check:changed` builds or names its missing `dist/` prerequisite" | **Holds, and it is the cheapest item in either plan** | Moving `dist/` aside makes `check:changed` print dozens of `TS2307` errors, because the root `tsconfig.json` includes `test/**/*` and 710 test files import `#dist/…`. No source file does (0 imports), so the dependency is exactly the test program. |
| "`npm run verify -- --feature=<id>` wraps the soak harness, on demand" | **Holds, unbuilt** | No `verify` script in `package.json`; `soakLaunch` and `soakDriver` exist. |
| "Gate report: `npm test -- --report=<path>`" | **Holds** | The compiled gate already accepts `--report` and imports `./gateReport`; the source is missing. |
| "Nightly real-app run, non-blocking; cached fixture install in the nightly job only" | **Holds, unbuilt** | No workflow schedules anything. The fixture is 453 MB with a lockfile, so a lockfile-keyed cache is the right shape. |
| "Expiry on allowlists and known failures: owner, expiry, one report" | **Half true, and less broken than this review first claimed** | `test-timing` already enforces expiry (`expiresDay < today` fails), caps the window at **190 days** (`daysMax`) and fails a count above its entry. The two holes are that a *new* entry can be added freely, and a count *below* its entry is only reported. `quarantine.json` carries owner, reason, two red run URLs and a ≤ 7-day expiry; `test/corpus/expectations.json` asserts a known failure still fails; `knownFlakes.mts` has no expiry at all. What is missing is one report, not the concept. |
| "Feature map and its policy test are a second backlog" | **Holds** | And the useful half — which suites a change can reach — is derivable (B1) instead of maintained. |
| "`Verified:` stamps are ceremony" | **Holds** | Agreed. This review proposed them in observe mode; they add nothing the report does not already hold. |
| "`Check-change:`, test-integrity and required CODEOWNERS add approvals and block refactors" | **Partly, for a better reason than the one given** | 1% of non-merge commits touch a guarded file, so the approval tax is small, not large. The decisive objection is different: GitHub does not let an author approve their own pull request, so a required `CODEOWNERS` review **deadlocks a solo maintainer's pull requests** unless a second reviewer or a bypass list exists. And the incident history does not support test-integrity: the audit mapped all 86 removed test titles to commits that changed the contract on purpose. |
| "`AGENTS.md` already protects the gate files from agents" | **False** | `git checkout -- .`, `git restore .`, `git reset --hard` and `rm -rf scripts/policy` are all allowed by the shipped `commandVerdict` (M6). The guard matches names, and a whole-tree command names none. The 13 sweeping commits in `docs/regression-audit.md` are that hole being used. |
| "`verify-smoke` on pull requests is another macOS job" | **Overstated** | The Style soak has no platform gate and runs under Xvfb on Linux; the objection is to the original proposal's platform choice, not to PR evidence in principle. |
| "Mutation, differential, defect injection, timer work: no clear payoff yet" | **Judgment** | 565 ambient timer calls in `src/`, `electron/` and `shared/`, and the repo records timing flakes (`docs/test-timing-audit.md`). Deferring is defensible; "no payoff yet" is not the same as "no evidence". |
| "Metrics: nothing to measure until the report exists" | **Holds** | And it argues for building the report before anything it would measure. |

### What the lean plan is silent about

1. **The loop's cost.** The rule forbids *adding* time; it says nothing about the 20–30 minutes already there. Every item in §5 A and §5 F *removes* time, so they pass the rule without argument — they are simply absent from the table.
2. **The hole.** Removing test-integrity on the strength of "`AGENTS.md` already protects the gate files from agents" is sound only if it does. It does not.
3. **Who triages a red nightly.** "A red run opens an issue" with no owner is how an allowlist reaches 299 entries.

## 3. Corrections to this review's first draft

Written down rather than edited away, because they are the same kind of claim this review is asking others to check.

| What I wrote | What is true |
|---|---|
| "295 of 299 `test-timing` entries expire on the same day eighteen months out — a permanent allowance with a date-shaped ceremony" | The expiry is enforced and the window is capped at 190 days; 2027-05-18 is 180 days after the bulk `added` date, the maximum the scan allows. The real gaps are that a new entry can be added freely and a below-count is only reported. |
| "86 removed test titles" as evidence of silent weakening | The audit maps all 86 to commits that changed the contract on purpose. The evidence supports the sweep class (13 restored files), not test deletion. Test-integrity should **not** be resurrected on this evidence. |
| "Required CODEOWNERS review" as a control | Infeasible for a solo maintainer: GitHub forbids self-approval. It needs a second reviewer or a bypass list. |
| A wave list that omitted the clean-checkout preflight, on-demand `npm run verify` and the nightly | All three are in the maintainer's kept list, all three cost the pull-request loop nothing, and this review should have proposed them. The plan now does. |

## 4. What the current loop does to an agent

Six mechanisms, all measurable, all fixable without adding a check:

**M1. Prompt fatigue at the wrong granularity — and a prompt that says nothing.** 51 files are behind `ask`. The unit of approval is a single edit, so a coherent five-file change to `scripts/policy/` asks five times. Worse, the prompt carries a file name and a generic reason, never the change: the first prompt is the only one that could inform a decision, and the rest are a speed bump, not oversight. Claude offers "always", Pi does not; Codex refuses outright and the agent must relay a question to a human who already answered it by asking for the task. The one escape hatch (`STACKI_ALLOW_POLICY_EDITS=1`) is session-wide, all-or-nothing, and leaves no record that a human approved *which* files for *which* change.

**M2. The edit-time check is the most expensive and the least conclusive.** 8.5 s per file, and its verdict can change when a later edit changes a type. The agent pays the cost early and still has to wait for the stop boundary.

**M3. The same question is asked at four points.** Post-tool (prettier + scan + ESLint on the file), stop (prettier + scan + ESLint on changed files + 7 × tsc), `pre-commit` (prettier check + scan + ESLint on staged files), `pre-push` (all of it again, whole tree). Only the last two earn their cost: they are the boundaries where a decision becomes durable.

**M4. Expiries that never expire.** 295 of 299 `test-timing` entries expire on the same day eighteen months out. An expiry that far away is a permanent allowance with a date-shaped ceremony. The ratchet idea in [`README.md`](./README.md) is right; the implementation is not a ratchet, because nothing requires the total to fall.

**M5. No impact selection, so agents run either everything or nothing.** The failure mode is not laziness, it is arithmetic: 46.6 minutes of serial suite time against a median of 0.64 s per suite means the distribution is what makes "run it all" unusable, not the individual test.

**M6. The gate protects file names, not tree state.** `pathVerdict` asks for a file under a gate path; `commandVerdict` asks only when a shell command *names* one. A whole-tree operation names none. Run against the shipped function:

| Command | Verdict |
|---|---|
| `git checkout -- eslint.config.mjs` | ask |
| `git checkout HEAD~3 -- eslint.config.mjs` | ask |
| `git checkout -- .` | **allow** |
| `git checkout HEAD~5 -- .` | **allow** |
| `git restore .` | **allow** |
| `git reset --hard HEAD~2` | **allow** |
| `git read-tree -u --reset HEAD~2` | **allow** |
| `git stash pop` | **allow** |
| `rm -rf scripts/policy` | **allow** |
| `mv scripts/policy /tmp/x` | **allow** |

`docs/regression-audit.md` records 13 sweeping commits in which files were set back to older blobs, every one found by hand. This is the hole they went through, and an agent, a contributor, or a merge can use it today. The folder cases are the same bug seen from the other side: `POLICY_PATTERNS` requires a file beneath `scripts/policy/`.

The fix is not a longer list of git subcommands — `core.mts` already says a shell is Turing-complete and calls itself a guard rail, not a sandbox. The fix is to judge the **outcome**: snapshot the 51 guarded files before a tool call and compare after. Reading all 51 costs **0.72 ms**; `git status --porcelain` costs under 10 ms. Then ask when a guarded file changed without being in the edit's declared paths, and say which files. That also closes `rm`/`mv` on a guarded folder, and it is what makes a grant (A4) meaningful, because the thing being approved has a diff.

## 5. What to build, in order

This is the catalogue the plan draws from; [`dx-plan.md`](./dx-plan.md) decides what ships, in what order, and §6 there lists what is declined.

Items are ordered by what they buy and what they risk: **A0 closes a hole**, A and F0/F6 remove pure waste, B and F1/F3–F7 buy speed, C makes the evidence exist, D makes weakening visible, and F2/F5 spend oversight. Items marked **gate** need a human's approval because they change a gate file; the rest are additive. Rows marked **DECLINED** are kept here so the reasoning is visible, not deleted: the lean plan removed them, and §3 above records where its reasons hold and where they were stronger than it knew.

### A. Remove friction (first week; no new checks)

A0 comes first and is not optional: it is the only item here that closes a hole rather than saving time.

| # | Work | Acceptance | Files |
|---|---|---|---|
| A0 | **Judge the outcome, not the command (M6).** Snapshot the 51 guarded files before a tool call and compare after; ask when one changed without being in the edit's declared paths, and name it. Add Bash to the post-tool matcher so a shell command is covered as well as an edit tool. | Every command in the M6 table prompts; naming a specific non-gate file still passes; a guarded file cannot change silently through any command. Cost ≤ 10 ms per tool call. | `scripts/agent/hook.mts`, `.pi/extensions/…`, `.claude/settings.json`, `.codex/hooks.json` **gate** |
| A1 | **Stop hook answers nothing when nothing changed.** Return in under a second when `changedFiles` is empty and the last stop on this HEAD passed with the same tool versions. | `npm run check:changed` on a clean tree: 18.7 s → **< 1 s**. `check:local` still checks the world. | `scripts/policy/checks.mts` **gate** |
| A2 | **Run the seven `tsc` programs concurrently**, bounded to 3, first failure wins. They are independent `--noEmit` programs with separate buildinfo files. | Warm 7-project check ≤ 8 s on 8 cores (now 15.2 s); memory stays under the existing child bound. | `scripts/policy/checks.mts` **gate** |
| A3 | **Move ESLint off the per-edit path.** Post-tool keeps Prettier (0.16 s) and the policy scan (1.6 s, whole tree); ESLint runs once, at the stop boundary, over the change set. | An edit round trip ≤ 2 s (now 8.5 s+). The stop hook still blocks on any lint finding, so nothing weakens — it moves. | `scripts/policy/checks.mts`, `scripts/agent/hook.mts`, `.pi/extensions/stacki-policy/index.ts` **gate** |
| A4 | **DECLINED (deferred).** **Approval grants — after A0 and D1/D3, not before.** One human answer covers a named path set for a bounded window, stored in `.git/stacki-grants.json`. The harness writes the grant on the human's answer; the agent cannot (the edit-tool verdict already denies `.git/`, and the shell verdict needs the same rule for this one path). Expired, malformed, or over-limit grants fail closed to `ask`. The hook prints the `Check-change:` line to paste into the commit. | Editing five gate files in one task prompts **once**, and the prompt shows the guarded files the change touched. A grant for `scripts/policy/` does not allow `eslint.config.mjs`. A `bash` redirect at the grant file is denied. | `scripts/agent/core.mts`, `scripts/agent/hook.mts`, `.pi/extensions/…` **gate** |
| A5 | **Close the two holes in a ratchet that already works.** `test-timing` enforces expiry and caps the window at 190 days (`daysMax`); what is missing is that a new entry can be added freely, and a count below its entry is only reported. Require a new entry to be paid for by lowering another in the same change, and make a below-count fail. | Adding an entry without lowering another fails. A change that lowers a count passes. The total only falls, and no new date is invented. | `scripts/gate/testTimingScan.ts`, `testTimingAllowlist.json` **gate** |
| A6 | **DECLINED.** **Convert the source-text suites where a rule can hold the same claim.** 31 suites assert on source text to prove wiring. This is a judgment, not a measurement: the argument is that a text match cannot fail for the right reason. Convert one to an AST/lint rule per area; keep the rest with a written reason; count none of it as a speed win. | Every remaining caller of `test/helpers/sourceText.js` carries a reason, and at least one area's rule replaces its suite. | `test/**`, `eslint.config.mjs` if a rule replaces one **gate** |

A0 is the one that closes a hole. A1–A3 and A5 are free. A4 is the one a person will feel, and it waits for D1/D3.

### B. Make the right test cheap (the selector)

| # | Work | Acceptance | Files |
|---|---|---|---|
| B1 | **`npm test -- --affected[=<ref>]`.** Build a module graph over the source files, select the suites whose transitive imports reach a changed file, and print the reason for each. Any unclassifiable input selects everything. 737 suites load compiled output under `#dist/`; `tsc` preserves the source path in `dist/`, so the mapping is one-to-one. Two exceptions are whole-area dependencies: 40 suites load the `preload` bundle and 3 the `renderer` bundle, so any change under those areas selects all of them. | A change to `src/features/style/panelField.ts` runs the always-run floor plus the closure, names every reason, and finishes in ≤ 90 s. A change to `shared/**` or a config selects all, and says so. A tree with no changes runs nothing. | `scripts/gate/…` **gate** |
| B2 | **Graph cache** under `node_modules/.cache`, keyed by content hash; built with the TypeScript API (already a dependency); bounded file count; any error → select all. | Warm graph ≤ 2 s. A corrupted cache selects all rather than selecting nothing. | new script |
| B3 | **A measured always-run floor, shrinking by declaration.** A suite that walks the tree (118 today) or asserts on source text (31) is global and always runs. `testSuites.ts` gains `reads?: readonly string[]` so a suite that reads a fixture names it and moves into the graph; a suite whose reads are undeclared stays global. | The selector prints the floor and its size, and a test pins the floor so it cannot grow silently. Changing `studio/test/fixtures/site/**` selects the soak suites. Changing `docs/**` selects none. | `scripts/gate/testSuites.ts` **gate** |
| B4 | **`pre-push` runs the affected set plus the static checks; CI stays complete.** Print the scope and the count; the gate marker records the scope so a second push repeats nothing. | A one-file push: minutes, not tens of minutes. The printed scope names every suite and why. CI is unchanged. | `scripts/policy/pushChecks.mts` **gate** |
| B5 | **`npm run shape:report` — advisory, never blocking.** For the files the change touched: statement count, largest function by cognitive complexity, and the delta against `HEAD`. | It cannot fail. The PR summary shows it. No threshold is invented. | new script |

B1–B4 are the single largest win in this document. The measured numbers support the target: a suite costs 1.9 s on average and 0.64 s at the median, a targeted run pays 6.4 s of fixed build cost, and the always-run floor is about 150 suites — roughly 40 s of suite work at 8 jobs, so a typical selection is 60–90 s instead of 20+ minutes. The floor is the honest part of the estimate: it is where the selector's accuracy stops paying until the `reads` declarations land.

**Correctness of the selector is the risk**, and it is the same risk the repo already handles well elsewhere: make the safe direction the default (unknown → everything), test the selector against known change→suite pairs in the gate's own suite, and keep CI complete so a missed edge costs a red CI run, not a broken release.

### C. Evidence: recover first, then extend

| # | Work | Acceptance | Files |
|---|---|---|---|
| C1 | **Recover the gate report.** `dist/scripts/gate/gateReport.js` and its `.d.ts` hold the schema, bounds, and parser; `dist/scripts/gate/runTests.js` holds the wiring. Rebuild `scripts/gate/gateReport.ts` from them, add the parse-test (known-good, each bad shape, each bound), and re-wire `--report=<path>`. | `npm test -- --report=/tmp/r.json` writes a report the parser accepts; a malformed report is refused with a named problem; the file list of a clean build matches the source tree. | `scripts/gate/*` **gate** |
| C2 | **Upload the report in `check.yml`** and link it from the job summary. | A red job names the failing suite, its duration, its output tail, and the one command that reproduces it. | `.github/workflows/check.yml` **gate** |
| C3 | **DECLINED.** **Feature map v0: five journeys, not thirty-one.** `style/panel-edit`, `design-mode/copy-safety`, `page/edit-undo`, `publish/publish-site`, `recovery/compile-error`. A policy test asserts each claimed scenario path exists and each has a failure outcome. | Adding a scenario without an entry fails; adding an entry whose scenario is missing fails. | `docs/verification/features.json` (new), a policy test **gate** |
| C4 | **DECLINED.** **`Verified:` trailer in observe mode.** `commit-msg` parses and prints the stamps; nothing blocks for a month. | `git log` answers "what was verified for this commit" without a chat log. No new refusal. | `scripts/policy/commitMessage.mts` **gate** |

C1 is the cheapest real evidence in the whole plan, and it removes a reproducibility defect at the same time. It should be the first item after A.

### D. Integrity — observe, then enforce

D1 and D3 are the precondition for A4, not a later phase: they are the diff-level check that replaces the blind prompt. D2 is a GitHub setting and can land any time.

| # | Work | Acceptance |
|---|---|---|
| D1 | **DECLINED.** `test-integrity` in observe: merge-base inventory of removed test titles, new `.skip`/`.only`, new allowlist entries, raised counts. Report only. | A PR deleting a test prints a warning with the title and the file; nothing blocks. |
| D2 | **DECLINED.** Required CODEOWNERS review for the protected paths. This is a GitHub setting, not a file; document the exact setting and the paths. | A PR touching `scripts/gate/` cannot merge without the owner's review. |
| D3 | **DECLINED.** `Check-change:` parsed by `commit-msg` when the diff touches a protected path — warning first, then required. | A silent test deletion becomes a visible one. |
| D4 | One debt schema for quarantine, the timing allowlist, corpus expectations and known failures; one parser; one report; expiry ≤ 90 days. | An entry with no owner, reason, or expiry is invalid. An expired entry fails. |

D1–D3 are the package's Phase 2 and are right. D4 is the one that fixes M4: today's allowlist is 299 entries of ceremony; a schema with a 90-day ceiling makes it a ledger.

### E. Intake: GitHub issues and PRs

| # | Work | Acceptance |
|---|---|---|
| E1 | `.github/ISSUE_TEMPLATE/bug.yml` and `feature.yml` asking for the feature id, the reproduction, expected/observed, environment, and the evidence (screenshot, log). | A new issue carries the fields a scenario needs; triage is copying, not interviewing. |
| E2 | **DECLINED.** `.github/pull_request_template.md` with the ten rubric questions in short form, the `Check-change:` line, and the evidence link. | A PR states its journey, its failing case, its failure path, and what was not verified. |
| E3 | **DECLINED.** Labels that mirror the feature map's `risk`: `risk:data-write`, `risk:release`, `risk:ui`, `risk:contract`, `risk:low`. | Whether a PR blocks a release is decided at triage, not in review. |

### F. Pull-request CI: the 20–30 minutes

This is the section that answers the wait the owner reports. F0, F3, F4, F6 and F7 need neither B nor C and can ship on their own; F1 wants the per-suite durations from the gate report (C1) and F2 wants the selector (B1).

**Where the time goes.** `check.yml` produces 20 job instances per run: `policy` (1), `static` (1), `studio` (3 — one per platform), `shard` (12 — 4 shards × 3 platforms) and three `test (<os>)` aggregates. Seventeen install twice (`npm ci` plus `npm --prefix studio ci`) and twelve run the full clean build (33 s here, two to three times that on a 3-core runner). Five things are duplicated or unbounded:

| Waste | Size |
|---|---|
| **`npm ci` itself builds the world.** `postinstall` = `fix:install` (two `build:scripts`) + `build:runtime` (a third `build:scripts`, then `clean`, `contracts`, `app-ui-kit`, `electron`) + `hooks:install`. Every one of the 17 jobs pays it, and 12 then `build:clean` and build again | 2 full build chains per shard job |
| Every shard re-runs the clean build (112 MB of output) | 4× per platform |
| Shards are balanced by hash, not duration; shard 3 carries the soaks | sets the wall clock for the platform |
| Studio's verify runs on all three platforms (600 s measured on macOS) and `assessShards` requires it there | 3× the longest single job |
| `policy` and `static` both install and both run Prettier + the policy scan; `static` re-runs the `tsc --noEmit` and `tsc scripts` programs that `npm run typecheck` already covered | 1 install, ~3 min of duplicated compiler work |

| # | Work | Acceptance | Files |
|---|---|---|---|
| F0 | **Stop building during install, and report install failures as install failures.** CI installs with `npm ci --ignore-scripts`, then runs exactly the steps a job needs (`install-electron`, `fix:pty` for Linux's sandbox and pty), and builds once. The interactive path keeps `postinstall` as it is. | A job log shows one build, not two. A compile error no longer fails a step called "install". | `package.json`, `.github/workflows/check.yml` **gate** |
| F1 | **Balance shards by measured duration.** A checked-in assignment derived from the gate report's per-suite durations (greedy longest-first, stable tiebreak), falling back to the hash when a duration is unknown. | The slowest shard is within 15% of the mean; no shard carries more than three `alone` suites (11 across 4 shards), and the two longest are in different shards; the property test still proves every suite is in exactly one shard. | `scripts/gate/testShard.ts` **gate** |
| F2 | **A PR runs what the change can reach; the full matrix runs on `main` and nightly.** Classify first: `electron/**`, `src/**`, `shared/**`, `studio/**`, native/packaging → the current matrix; `docs/**`, `test/**`, `scripts/**` → Linux and the affected set. | A docs PR finishes in under 2 minutes. A renderer PR runs the affected suites on all platforms. `main` runs the full matrix before any tag; `releaseStatus` still proves the exact SHA. | `.github/workflows/check.yml`, `scripts/release/checkShards.mts` **gate, release contract** |
| F3 | **Build once per platform, share to the shards.** One `build` job per OS uploads `dist`; the four shards restore it and skip the clean build. | A shard log shows the restore, not `build:clean`; a restored tree that does not match the commit fails loudly instead of testing the wrong build. | `.github/workflows/check.yml`, `scripts/gate/gatePlan.ts` **gate** |
| F4 | **Collapse `policy` into `static`.** One Linux job installs once and runs `check:local`; the `--checks=desktop` extras move into it. | One install fewer, one job fewer to wait on, and no compiler program runs twice. | `.github/workflows/check.yml`, `scripts/release/releaseStatus.mts` **gate** |
| F5 | **Studio's verify on Linux only.** It compiles, lints, formats and runs `tsx --test` suites — nothing platform-specific. | The job drops from 3 to 1 and the macOS queue loses a 10-minute job. | `scripts/release/releaseStatus.mts` **gate, release contract** |
| F6 | **Cache both installs.** `setup-node` keys `npm ci` on the root lockfile only; add `cache-dependency-path` for `studio/package-lock.json`. | A warm job's install is cache-served on every platform. | `.github/workflows/check.yml` **gate** |
| F7 | **A classify job so a docs-only PR runs one job.** Keep the required `test (<os>)` checks present and green by short-circuiting them, not by `paths-ignore`, which leaves a required check pending. | A README PR completes in ~1 minute with all required checks satisfied. | `.github/workflows/check.yml` **gate** |

F0, F3, F4 and F6 are mechanical and verifiable from a job log. **F2 and F5 change the release contract** — today every pull request proves three platforms and three Studio verifies, and `assessShards` enforces it. Moving that proof to `main` trades a later discovery of a platform-specific regression for a PR loop that people will actually wait for. That is the owner's call, not a mechanical change, and it belongs in `dx-decisions.md` as a one-way door.

**Before reordering any of F, read one run's job timings.** The diagnosis above is from code, not from logs, and the items are not equally likely:

```
gh run view <run-id> --json jobs --jq '.jobs[] | [.name, .startedAt, .completedAt, .conclusion] | @tsv'
```

Three numbers decide the order: how long a job spends installing, how long a shard spends building, and which shard finishes last. If install and build dominate, F0 and F3 are the win and F1 is secondary. If the last shard is far behind the others, F1 is. If the wall clock is queue time on macOS rather than job time, only F5 and F2 help. Guessing between those three is how a plan spends a week on the wrong item.

Expected shape after F1–F7: a docs PR ~1 min; a normal code PR 6–10 min (affected suites on affected platforms, one build per platform, one Studio verify); `main` and nightly unchanged in coverage at the current ~20–30 min.

**An alternative I am not proposing:** raising `CHECK_SHARD_COUNT` from 4 to 8 halves each shard's suite work, but multiplies installs and clean builds by two and spends GitHub minutes to buy wall clock. F1 and F3 remove the duplication that makes that trade look necessary.

## 6. The three complaints, answered directly

**"Gates are too restrictive; I keep pressing yes or no."** Two separate defects sit under this, and neither is the restriction. First, the prompt is blind: it names a file, not the change, so the first prompt is the only one that could carry information and the rest are a speed bump (M1). Second, the guard it stands for does not hold — a whole-tree `git checkout -- .`, `git restore .` or `rm -rf scripts/policy` walks past it, which is the mechanism behind the 13 sweeping commits in `docs/regression-audit.md` (M6). A0 fixes the guard, D1/D3 make a weakened check visible as a diff, and A4 replaces N blind prompts with one scoped approval whose reason is recorded. Granting before the outcome check would be a net loss of oversight, which is why the order changed.

**"Length limits made the code more complex."** There is no length gate in this repo today: no `max-len`, no `max-lines`, no `max-lines-per-function`; Prettier's 160 is a wrap target and `docs/enforcement.md` says so explicitly. The analysis in `docs/file-limit-proposal.md` explains why that is correct: a cap on length leaves density unconstrained, so an optimizer spends the free variable, and the observable result is nested ternaries and `reduce` chains in a shorter file. Two consequences for this repo:

1. **Write the rule down as a rule, not a gap.** Add one line to `AGENTS.md` §11 and the enforcement map: size is judged in review; no check holds line, function, or file length; a proposal to add one must name the density control that ships with it. Without that, the next contributor or agent proposes `max-lines` again and the cycle restarts.
2. **The one surviving density measure has the same incentive problem.** `sharedAssertionsPerFunctionMin: 0.57` is a repository-wide average over ~500 functions. No single change can move it, so it teaches nothing, and the cheapest way to move it — adding `assert(x !== undefined)` to trivial functions — is the exact behavior the rule exists to prevent. Keep the floor, but report *per-file deltas on changed files* instead of one average, and count only assertions on a non-trivial condition. That turns a number nobody can act on into a finding attached to the diff.

What replaces length: B5. A report that shows the touched files' shape and their delta informs a reviewer without inventing a threshold that agents will optimize around. Zero false positives is a feature.

**A density gate would be worse than a length gate here, and `docs/file-limit-proposal.md` proposes one.** Its function-level companions are `complexity: 12`, `max-lines-per-function: 60` and `sonarjs/cognitive-complexity: 15`. This codebase's central idiom is the exhaustive `switch` over a discriminated union, which `AGENTS.md` §1 *requires*; a cognitive-complexity score counts every `case` and every nesting level. Measured case labels in one file: `src/editor/loopQuery.ts` **108**, `src/features/apps/appRpcHost.ts` 85, `shared/engine/intent.ts` 78, `src/editor/loopSections.ts` 64. A threshold of 15 would fail files for doing exactly what the standard mandates, and the only ways to pass would be to split an exhaustive switch into a lookup table with no exhaustiveness proof, or to add disables. Before that proposal is adopted, the `sharedAssertionsPerFunctionMin` argument applies to it twice over: it measures a proxy and it moves the code in the wrong direction. If a shape signal is wanted at all, it is B5 — advisory, attached to the diff, never a threshold.

**"Tests take too long and are often irrelevant."** Both halves are real and they have different fixes:
- *Too long locally*: 46.6 minutes of serial suite time for 1,590 suites; 5.8 minutes at 8 jobs; plus 3–4 minutes of duplicated static checks. B1–B4 make the loop 40–60 s for a typical change. A1–A2 remove the 19 s idle tax on every agent turn.
- *Too long in CI*: 20–30 minutes, and the arithmetic says it is not the sum of the tests but the slowest shard (item 4 in §1), three Studio verifies, and four clean builds per platform. F1–F7 attack those four directly; F2 is the one that scales with the change rather than with the repository.
- *Irrelevant*: an agent cannot tell which of 1,590 suites matter, so it runs all or none. The selector prints the reason for each selection, which is the part that makes it trustworthy — an agent that can see *why* a suite was selected can judge whether the set is wrong.
- *Slow tests that stay*: the p99 of 43 s against a median of 0.64 s is about a hundred suites. That tail is worth auditing once (the way `docs/test-timing-audit.md` audited the flakes) rather than repeatedly waiting out — and it is the same tail that decides which shard is last.

## 7. What to take from `agent-os-starter`, and what to leave

The starter is an operating framework, not an enforcement engine. Its own README says so. Most of it duplicates what this repo already does better: `AGENTS.md` is a stronger standard than `AOS.md`; `docs/enforcement.md` is a stronger rule map than `constraints.md`; the workflows are a generic restatement of the discipline that `AGENTS.md` already states concretely.

Four mechanisms are worth importing, because the repo lacks them:

| Starter artifact | What the repo lacks | Where it should land |
|---|---|---|
| `registries/constraints.md`: hazard archetype, enforcement tier, diagnostic, **provenance**, **lifecycle with retirement** | The rule map says rule → mechanism. It has no hazard class, no origin, and no way to retire a rule. That is exactly how a gate becomes permanently restrictive. | Three columns on `docs/enforcement.md` (hazard, provenance, review-by), plus "Changing a rule" gains a retirement path. |
| `templates/correction-record.md` | The repo writes excellent audits (`docs/regression-audit.md`, `docs/test-timing-audit.md`, `docs/error-proofing.md`) and then they are one-off files with no lifecycle. | `docs/corrections/` — one short record per recurring failure class, each naming its enforcement tier and the check that now holds it. The gate-report loss in §3 is the first entry. |
| `core/risk-model.md` (I × L × U) and `core/trust-policy.md` (A0–A4) | The verification package asks "which journeys block a release" as an open question. The repo has no vocabulary for it, so everything becomes a blocker. | Use the `risk` field in the feature map (C3) and the grant scopes in A4. Do not add a scoring document; borrow the four labels. |
| `metrics/scorecard.md` | There is no measured number for the loop itself, so a gate can get slower forever and nobody sees it. | Four numbers, printed by the gate report (C1): stop-hook p50, affected-set size, flake rate, debt age. Not seven, and no dashboard. |

Leave: the 40-file skeleton, a second standards document, `adapters/`, the project template, and the 7-metric scorecard. Importing a framework to hold five ideas costs more than the ideas are worth, and `AGENTS.md` already carries the authority a second document would compete with.

## 8. Open questions for the owner

The five calls the plan needs — the tool-call guard, grants versus a better prompt, and the three platform questions — are compared with their alternatives in [`dx-decisions.md`](./dx-decisions.md). These are the questions that page does not answer.

1. **Affected selection and trust.** Is a local pre-push that runs the affected set acceptable, given CI stays complete? The alternative keeps a 20-minute local gate that agents will learn to skip.
2. **Budgets.** What p95 should an agent's turn end cost, and what p95 should a PR wait? I propose 10 s warm / 60 s with a changed core module, and 10 minutes for a code PR; over budget, cut a check or a shard rather than extend the wait.
3. **Work loss before commit.** An agent wrote `scripts/gate/gateReport.ts`, built it, and lost it before any commit. Should the stop hook refuse to finish when the working tree holds a new source file that no commit contains — or is that a habit to put in `AGENTS.md` and skip the check?
4. **Feature map ownership.** Five journeys or thirty-one? I propose five, owned by whoever ships each journey, with `whyNoRuntime` for the rest.

## 9. What I did not do

- I did not run CI, and I did not read its logs. The job graph, the install and build duplication and the shard assignment are read from `check.yml`, `releaseStatus.mts`, `checkShards.mts` and `testShard.ts`; the local build cost is measured. The 20–30 minute figure is the owner's observation. The *split* between install, build, shard work and queue time in §5 F is an inference, which is why that section asks for one run's job timings before anything is reordered.
- I did not run the full gate. Its static half and a 177-suite sample plus a 243-suite sample are measured; the 127 Electron suites are not, and this machine's Chromium is not usable, so Electron numbers here are failure-mode measurements, not performance ones.
- I did not measure the `postinstall` chain (F0). It is read from `package.json`: two `build:scripts` under `fix:install`, a third inside `build:base`, plus `build:clean`, `app-ui-kit`, `contracts`, `electron`. The conclusion that it is duplicated in all 17 jobs follows from `npm ci` running `postinstall`, not from a stopwatch.
- I did not change any gate file. A0–A5, B1–B4, C1–C2, C4 and F0–F7 touch gate files and need approval.
- I did not build the module graph or prove the selector's coverage; B1's acceptance criteria are a target, not a result. I did run the shipped `commandVerdict` against the 15 commands in the M6 table, on this tree.
- I did not measure Windows or macOS. Every absolute number here is one Linux box.

## 10. What would make this plan wrong

A plan that cannot say what would falsify it is a preference. These are the observations that would reorder the work, and where each one comes from.

| If this is true | Then | How to see it |
|---|---|---|
| Install and build dominate a job (≥ 4 min) | F0 and F3 explain most of the 20–30 minutes; B and F1 are secondary | the job timings above, split by step |
| The last shard finishes far behind the others (> 5 min) | F1 is the win; install work is hygiene | the same log, per shard |
| The wait is queue time on macOS, not job time | no code change helps; only fewer macOS jobs (F5) and a nightly matrix (F2) | `startedAt` to `completedAt` per job vs the run's wall clock |
| Agents rarely run `npm test` at all | the selector (B) changes nothing; the stop hook (A1–A3) is the whole answer | the gate report's targeted runs per week (C1) |
| Reverts and lost work are rare enough to accept | M6/A0 is a lower priority than A and F | `docs/regression-audit.md` again, over the last two months |
| A contributor's PR has stalled on a gate prompt | A4 is the highest-value item, and D1/D3 must land with it | issue and PR threads, which I did not read |
| The 43 s p99 suites are timing soaks with no failure outcome | they belong in the nightly matrix, not in any PR run | `test-timing` allowlist and the `alone` list |

The one thing I would not change on this evidence: **M6 is real, and it is the mechanism behind the losses already recorded.** Everything else here is a bet about where the minutes go.
