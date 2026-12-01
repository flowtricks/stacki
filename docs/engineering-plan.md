# Engineering plan: limits, tests and structure

Written 2026-12-01 from an audit of the tree at `744ede75f` (branch `chore/size-limits`). Every
number below was measured; the method is named next to it. Section 6 lists what is still a guess.

## 1. Summary

**What is good**

- Desktop's features are already well separated: the lint rule `stacki/source-layers` lets one
  Desktop feature import another only along 32 listed imports, and Desktop has no folder-level
  import cycles.
- The real limits are real: the Studio release sizes match what installed apps accept, and the
  Studio asset size matches Cloudflare's per-file limit.

**What was in the way, now fixed (this pass)**

- **Size caps that blocked growth for no reason.** Ten caps on "how many files or modules" were
  pinned just above today's size, so every few features someone had to raise them or bend the code
  to fit. One was raised more than twenty times. All ten are now generous safety stops, not budgets.
- **Rules that produced busywork.** AGENTS.md asked for "two assertions per function". About a dozen
  commits in two months added assertions only to lift an average. The quota is gone from the text;
  the machine check behind it is a decision for you (D1).
- **Docs that said things that are no longer true** (an 800-line limit that was removed, test tools
  the repo does not have, limits deleted from the code). Fixed, and the goal of small,
  self-contained features is now written into AGENTS.md.

**What needs your decision or a next step**

| Problem | Number | Fix | Saves |
|---|---|---|---|
| The push check takes 16 minutes | 40% of it is 4 long "soak" tests | Run soaks nightly instead | ~6.5 min per push |
| CI fails often for no real reason | 15 of the last 100 runs were re-run, and 14 of those then passed | Track and fix the flakiest tests | Fewer red runs |
| Most Studio browser tests never run | 86 of 91 files | Run them nightly | Real coverage |
| Every change runs every test | 0 tests chosen by what changed | Pick tests by what a change touches | Push check in minutes |
| **Studio releases are nearly full** | **2% of the size limit left** | Ship a client that accepts more, now (D5) | Unblocks the next releases |
| App UI kit is about to hit its size limit | 94% used; half of it is every icon | Load only the icons it uses | −53% size |
| Studio has no feature boundaries | 522 imports cross Studio features; one big cycle | Add Desktop's rule to Studio, with a shrinking baseline | Features stop breaking each other |

## 2. Changed in this pass

### 2.1 Limits (commit `8061c23ea`)

| Limit | Was | Today's size | Verdict | Now |
|---|---|---|---|---|
| Renderer contract graph (`test/renderer/app/viteModules.test.ts`) | 200 modules | 200 | **Budget that measured nothing users feel.** Began as a loop stop (32), raised 20+ times, pushed modules to be merged or split to fit | 5,000 (safety stop) |
| `electron/handlers` folder (`handlerImports.test.ts`) | 100 files | 56 | Files-per-folder cap, protects nothing | 5,000 |
| Test files the gate finds (`scripts/gate/testDiscovery.ts`) | 2,000 | 1,611 (251 two months ago) | Would have refused new tests within weeks | 50,000 |
| Test files the timing scan reads (`testTimingScan.ts`) | 5,000 | ~2,000 | Same growth | 50,000 |
| Repository files the policy scan reads (`scripts/policy/limits.mts`) | 20,000 | 6,817 (853 two months ago) | Would have stopped every gate within months | 200,000 |
| Repository files / moves per step, move tool (`moveSourcesPlan.mts`) | 20,000 / 400 | 6,817 / largest feature ~300 | 400 moves is less than one big feature split | 200,000 / 2,000 |
| Adapter surface walk (`adapterSurface.ts`) | 20,000 | ~4,000 | Same growth | 200,000 |
| Studio shared-source inventory (`studio/scripts/assemble.ts`) | 4,000 | 2,489 (859 a month ago) | Not the real limit (the release limit is held separately) | 20,000 |
| Test path scan, three UI source scanners | 4,000–20,000 | 1,900–4,300 | Trees growing 2.5× a month | 50,000–100,000 |

**Kept, because they are real:**

| Limit | Why it is real | Headroom |
|---|---|---|
| Studio release bytes, 31,000,000 target / 32,000,000 max (`studio/test/releaseSize.test.ts`) | Every installed Desktop and Studio refuses a bigger update; 1.4.18 broke updates by going over | **30,348,893 bytes: 2% left** (measured with `buildRelease` today) |
| Studio release files, 2,950 target / 3,000 max | Same | 2,301 files: 22% left |
| Studio asset size, 20 MiB (`studio/scripts/assetSizes.ts`) | Cloudflare refuses any asset over 25 MiB and the whole deploy with it (issue #113) | ok |
| App UI kit script, 600,000 characters, test at 480,000 (`appUiKitSource.mts`, `appUiKitGraph.test.js`) | Every app frame downloads and parses it, and it catches unintended imports | **451,148: 94% used; it grew 80,000 in three weeks** |
| Every runtime input bound (`shared/core/limits.ts` and parsers) | Protects against hostile or broken input | not touched |

The UI kit limit is doing its job: an esbuild metafile shows **237,221 characters (53%) are the whole
icon table** (`src/ui/central/centralGeometry.tsx`), though the kit draws a handful of icons, plus an
IPC contract (`shared/ipc/fileExplorer.ts`) it does not need. Stage 3 fixes the cause instead of the
limit.

**Not changed, needs you:** the IPC handler count pin (`mainBoundaries.test.ts`, `handlers.size ===
349`, bumped 45 times since 1 September) is next to a stronger check (every channel has a parser),
but it also makes a reviewer notice each new IPC channel, which is attack surface. See D4.

### 2.2 Rule changes in the docs (owner may veto any)

| Where | Old | New | Why |
|---|---|---|---|
| AGENTS.md, Design goals | (none) | "Small, compartmentalized vertical features": each feature owns its folder; features meet only through lower layers or named entry files; no count quotas | The owner's goal, written down so every agent follows it |
| AGENTS.md, Non-negotiable 10 and §9 | "core logic averages at least two assertions per function" | Assert invariants the types cannot express; no quota. States truthfully that the scan still holds `shared/` to 0.57 | A quota rewards restating what a parser proved; ~12 commits added assertions only to lift the average (`af729a563`, `e969e68b7`, `543351ba2` …) |
| AGENTS.md, Definition of done | "~2 assertions per function in core logic" | Invariants asserted; new capability in its own feature folder | Same; adds the structure goal |
| AGENTS.md, §10 | (none) | "A bound and a budget are different": runaway guards ≥10× today's size; budgets only for real limits or costs users feel | The cause of every limit fixed in 2.1 |
| AGENTS.md, §16 | File order only | Features are vertical slices; what the boundary lint holds and what it does not yet (src/app, Studio, cycles) | Truthful about enforcement; points at this plan |
| AGENTS.md, Testing | "`expectTypeOf` (vitest) or `tsd`"; "property-based tests (e.g. fast-check)" | `// @ts-expect-error` lines in a `.ts` suite; seeded random runs like `test/simulator/` | None of vitest, tsd or fast-check is installed |
| AGENTS.md, Testing | (none) | "Test behaviour, not spelling" (no source regex, count pins or fixed pauses in new tests); "Pick the tests that prove your change" | ~280 suites match source text with regexes; count pins churn (above) |
| `docs/enforcement.md` | Assertion row; AI chat row cites `ai.browser.ts` as a check | Floor stated with the open decision; `ai.browser.ts` marked "run by hand, nothing runs it"; new rows for feature structure and sizes | Truthful about what runs |
| `docs/codebase.md` | "Every source file is within 800 lines, enforced by max-lines" | Notes the limits were removed on 2026-11-01 and why | Stale since November |
| `test/README.md` | "`npm test` — run this before every commit" | `check:changed` before you finish; `npm test` is the 16-minute full gate the push and CI run | Contradicted CLAUDE.md |
| `docs/contracts.md` | Describes caps removed on 2026-11-16 (`morphBudget.ts`, `previewMarkersMax`, `splicesPerIntentMax`, 5 more) | Says they were removed, by commit; one wrong path fixed | Stale |
| `studio/AGENTS.md` | "Keep functions at most 70 … lines" | Split by responsibility; no check counts lines | Studio's lint has no such rule. This file ships in Studio releases |
| `docs/file-limit-proposal.md` | "Status: Proposal" | "Proposal, not adopted", with the owner's direction and D6 | It proposed new count budgets |
| `docs/architecture-consolidation.md`, `docs/editor-core-tracker.md`, `docs/plans/prop-controls.md`, `docs/test-timing-audit.md`, `docs/releases.md` | Read as current | Status lines: historical / complete / Phase 1 built / one shard / current release flow | Each contradicted the code |

No security, privacy or safety rule was loosened. The gate-file protection, credentials rules,
release safeguards and runtime input bounds are unchanged.

## 3. Findings

### 3.1 Testing

**How many, and what kind** (`scripts/gate/testDiscovery.ts`, `studio/package.json`, file counts)

| Kind | Files | Runs in |
|---|---|---|
| Desktop suites (`test/`): renderer 938, electron 408, shared 202, scripts 50, simulator 13 | 1,611 (~9,600 test cases) | push gate, CI (3 OS) |
| … that launch Electron windows | ~130 directly, ~260 with helpers | same, 4 at a time |
| … that match source text with a regex (heuristic) | ~280 | same |
| Studio unit suites (`studio/test/*.test.ts`, `node:test` via `tsx`) | 223 (~1,080 cases) | push gate, CI (3 OS), Candidate |
| Studio browser suites (`*.browser.ts`, Playwright) | 91 | **only `browser.ts` and the one file it imports run, in Candidate** |
| `test/integration/*.js` | 19 | npm scripts by hand; 10 have no script at all |

**Where the 16-minute push gate goes** (`gate-spawn.log`, full gate, 969 s)

| Part | Seconds | Notes |
|---|---|---|
| Builds | ~15 | |
| Static checks, in parallel | ~224 | Studio verify 223 (its own tsc, lint, tests, build), ESLint 148, Prettier 50, tsc 41 |
| Suite pool (16 jobs) | ~295 | 1,594 suites; 3,998 CPU-seconds in all |
| **"Alone" phase, one suite at a time** | **~435** | 11 suites; **4 Design-mode soaks take 389 s** (Pages 177, Soak 89, Controls 79, Unlink 45) |

The 30 slowest suites take 41% of suite CPU time; 1,302 suites take under 2 s each.

**When checks run, and how often**

| Check | On each agent edit | Agent finish (`check:changed`) | Pre-push | CI `Check` | Candidate |
|---|---|---|---|---|---|
| Prettier, ESLint, policy scan | touched files | changed files | full gate, or `check:local` when the tree already passed | 1–2× | – |
| Desktop tsc | – | 7 configs, incremental | full | policy + static + 12 shard builds | 3 builds |
| **Studio assemble + tsc + lint + format** | **whole Studio, whenever any `src/`, `shared/`, `electron/` or `studio/` file is touched** | same | full | 3 OS | 1 |
| Studio unit tests | – | – | 1 | **3 OS** | **again** |
| Desktop suites | – | **none** | all 1,611 | all, 3 OS × 4 shards | – |
| Soaks and scale suites | – | – | all | all, 3 OS | – |

- **Nothing chooses tests by what changed.** `check:changed` runs no suites; push and CI run all of them.
- Pre-push runs either the full gate or, when the tree already passed it on this machine, `check:local`
  (`scripts/policy/pushChecks.mts`), never both.
- CI's `Check` runs on the pull request and again on the push to `main`.

**CI health** (`gh run list`, last 100 `Check` runs, 20 Nov – 1 Dec)

- 42 green, 44 red, 14 cancelled. **15 were re-run; 14 of those then passed.**
- Shard failure rate by OS (88 runs, from job data): Linux 4.8%, macOS 6.8%, **Windows 11.6%**; 55 of
  69 failed shard jobs failed on exactly one suite.
- Median `Check` run: 16.9 minutes wall, about 151 runner-minutes.
- 39 commits since 1 September name a flake, timeout, `ENOTEMPTY`, quarantine or a loaded runner.
  Most re-fixed: `appUiKitElements` (5), `variablePickerHeight`, `canvasImagePopup`, `appsViewTabs`,
  `slotTextHoverCanvas`, Studio `sourceWatch` (3 each).

**Low-value patterns** (regex heuristics over the test tree)

- ~280 suites read a source file and match its text: they fail on harmless renames and pass on real bugs.
  The three most edited (`mainBoundaries`, `singleWriter`, `designModeBoundary`) changed 116 times since 1 September.
- 104 assertions pin a count (`assert.equal(x.length, 12)`), the worst bumped 45 times.
- 299 files carry 1,079 fixed pauses, allowed until 2027-05-18 (`testTimingAllowlist.json`).
- 22 soak and scale suites run on every push and every CI shard.

**Gaps** (a module counts as covered if any test names it; a lower bound)

- `src/features/codeIntel`: 0 of 7 modules; `src/features/publishing`: 8 of 38; `src/ipc`: 15 of 47
  bridges; `electron/parse`: 14 of 28; Studio's `src/server`: no unit tests.

### 3.2 Structure

**Largest hand-written files, and what they mix** (generated icon and language files excluded)

| Lines | File | Separate jobs in one file |
|---|---|---|
| 2,553 | `electron/handlers/ai/agentHost.ts` | process supervision, environment, session lifecycle, option parsing, chat titles, change ledger |
| 2,085 | `shared/properties/appsRpc.ts` | protocol constants, ~40 message parsers, people and login helpers, cursor and capture types |
| 1,950 | `src/editor/conditionalValue.ts` | condition model, parser, code emitter, its own tokenizer |
| 1,517 | `electron/main.ts` | window, menu, protocol, permissions, settings and recents files, crash handling, update timer, 27 IPC registrations |
| 1,500 | `src/features/style/VariablePicker.tsx` | picker UI, ranking, hover preview, keyboard, positioning |
| 1,470 | `src/features/ai/aiStore.ts` | drafts, chat list, sections, chat lifecycle, diffs, mentions, focus |
| 1,271 | `src/app/state/useDesktopComponentCanvas.ts` | page writes, settings I/O, frame messages, navigation, measuring |

Long but focused (leave them): `shared/engine/planTree.ts`, `shared/page/markdownRead.ts`.

**Boundaries** (import graph built with TypeScript's own parser; script in §6)

| What | Today | Checked? |
|---|---|---|
| Desktop feature → Desktop feature | 32 imports, all on listed edges | **yes** (`stacki/source-layers`) |
| Desktop renderer layers, Electron areas, `shared/` areas | ordered | **yes** |
| `src/app` → inside a Desktop feature | **395 imports from 101 files** | no |
| Studio feature → Studio feature | **522 imports** | **no: Studio has no layer rule** |
| Studio → inside a Desktop feature | 127 imports into 106 files | no |
| Import cycles | 43 file cycles; **one Studio cycle holding all 24 Studio features and `studio/src/app`** | no |

- Studio's `project`, `source`, `collaboration` and `roles` folders act as its base layer
  (`projectClient.ts` is imported from 18 folders). Making them a layer clears much of the 522.
- Studio gets Desktop code as a copy (`studio/scripts/shared-source.json`, 2,489 files, kept by hand;
  8 Desktop files replaced by Studio adapters with no parity check; 13 import paths rewritten by plain
  string replacement).

## 4. Staged plan

Each stage lands alone, keeps every test passing and changes no behaviour unless it says so.
"Parallel" names stages that touch different files and can run at the same time.

| # | Stage | You get | Effort | Risk | Parallel with | Measured by |
|---|---|---|---|---|---|---|
| 1 | Nightly run; soaks leave the push gate | Push gate ~16 → ~9.5 min | S | Low | 2, 3, 4, 9 | Push gate seconds (969 → ~560) |
| 2 | Flake board and the top 10 fixes | Fewer red runs | M | Low | 1, 3, 4 | Re-runs per 100 runs (15 → <3); Windows shard failures (11.6% → <3%) |
| 3 | UI kit loads only its icons | Kit −53%; size gate safe for months | S | Low | 1, 2, 4 | Kit characters (451k → ~215k) |
| 4 | Studio release headroom (needs D5) | Studio releases keep shipping | S | Med | 1, 2, 3 | Bytes under the old limit; new limit in clients |
| 5 | Studio check once per finish, not per edit | Faster agent edits | S | Low | 6 | Post-edit hook seconds |
| 6 | Affected-test selection, shadow mode | Proof it would not miss failures | M | Low | 5, 7 | Misses over 2 weeks of CI (target 0) |
| 7 | Studio feature boundaries (lint + baseline) | Studio features stop leaking into each other | M | Low | 6, 8 | Baseline imports (522 + 127 → shrinking) |
| 8 | `src/app` entry files + cycle check (baselines) | Desktop shell stops reaching into features | M | Low | 7 | 395 → shrinking; 43 cycles → shrinking |
| 9 | Run the 86 Studio browser suites nightly | Coverage that exists but never runs | M | Med | 1 | Suites run nightly (5 → 91) |
| 10 | Affected tests at finish and push (needs D3) | Push check in minutes | M | Med | 11 | Finish ≤3 min; push ≤5 min |
| 11 | CI: build once per OS; mac/Windows full on `main` (needs D7) | Faster, cheaper PR checks | M | Med | 10 | PR wall minutes (16.9 → ≤10); runner-minutes (151 → ~70) |
| 12 | Split the god files, one per change | Small modules, one job each | M each | Low | each other, by file | Files over 1,200 lines with mixed jobs (7 → 0) |
| 13 | Convert source-text and count-pin tests (needs D8) | Tests that fail for real bugs only | M, ongoing | Low | 12 | Regex suites (~280 → falling); count pins (104 → falling) |
| 14 | Docs: split `contracts.md`, archive finished trackers | Docs you can find things in | S | Low | anything | `contracts.md` 3,700 lines → per-area files |

### Stage 1: nightly tier (quick win)

- **Goal:** endurance suites prove the app survives long sessions; they do not prove a given change.
  Run them once a night on all three OS instead of on every push and every shard.
- **Change:** a `nightly.yml` workflow on a schedule; a `tier: 'nightly'` option in
  `scripts/gate/testSuites.ts` for the 4 Design-mode soaks, `stylePanelSoak*`, `projectScale`,
  `astroEditorScale`, `screenRecordingElectron` and the `*Scale` suites; `npm test -- --tier=nightly`
  runs them. Release (`release:ship`) refuses when the last nightly on the candidate commit's ancestry
  is red.
- **Proof nothing is lost:** a test that lists every discovered suite and fails if one has no tier
  that some workflow runs (also catches orphans like today's browser suites). Every suite still runs
  at least daily on all three OS, and before every release.
- **Measure:** push gate 969 s → about 560 s (the alone phase drops from 435 s to about 25 s).

### Stage 2: flake board

- **Goal:** a red run should mean a real bug.
- **Change:** the gate already writes per-suite results; CI uploads them as an artifact, and a small
  script (`scripts/reports/`) tallies failures per suite over the last 100 runs. Fix the top 10, worst
  first (Windows shards, the `*Chromium` canvas suites, `welcome`, `styleWrites`, `popoverChipPress`).
  The 7-day quarantine (`scripts/gate/quarantine.ts`) stays as the only escape hatch.
- **Measure:** re-runs per 100 runs 15 → under 3.

### Stage 3: UI kit icons (quick win, code change)

- **Goal:** the kit script ships only the icons it draws.
- **Change:** split `centralGeometry.tsx`'s one icon table into per-icon exports (or have the kit
  import only the names it uses), and drop `shared/ipc/fileExplorer.ts` from the kit's imports.
  `appUiKitGraph.test.js` adds a check that the icon table is not among the kit's inputs.
- **Measure:** 451,148 → about 215,000 characters (metafile).

### Stage 4: Studio release headroom (needs D5)

- **Goal:** installed apps refuse a Studio release over 32,000,000 bytes; today's is 30,348,893.
- **Change:** in the next release, raise what clients accept (`shared/ipc/studioRelease.ts`, for
  example to 128,000,000 bytes and 20,000 files, still bounded), while the release itself stays under
  the old 31,000,000 target. Once nearly every install has updated (D5 sets when), raise the target.
  Meanwhile trim: vendored files Studio never imports, comments already stripped.
- **Risk:** this is a hostile-input bound on an update download, so it is your call.

### Stage 5: Studio check once per finish

- **Goal:** today every agent edit to any `src/`, `shared/`, `electron/` or `studio/` file re-runs
  Studio's assemble, two compilers, full lint and full formatting (`scripts/policy/checks.mts:50`).
- **Change:** the per-edit hook checks the edited file only; Studio's whole check runs at finish
  (`check:changed`), where it already runs. Hook change: your approval.
- **Measure:** seconds per edit hook before and after (see §6 for today's finish-check time).

### Stage 6: affected-test selection, shadow mode first

- **Goal:** run the suites a change can affect, and prove it misses nothing before relying on it.
- **How, with tools already installed:** build an import graph with TypeScript's `preProcessFile`
  (as the audit script does) from every suite to the source files it reaches: through `#dist/…`
  imports mapped back to their `.ts` sources, and through the esbuild entry files 659 suites bundle
  (read as roots). A change to a file selects every suite that reaches it; a change to a build
  script, config, `package.json` or `test/helpers` selects everything.
- **Shadow mode:** CI runs the full suite as today, and also prints which suites the selector would
  have chosen. A failing suite that was not selected is a miss.
- **Measure:** misses over two weeks of CI (target 0) and the share of suites selected per change.

### Stage 7 and 8: feature boundaries with baselines

- **Rule** (extends `scripts/eslintPlugin/sourceLayers.mts`, no new dependency): a feature is
  `src/features/<f>` or `studio/src/features/<f>`. Code outside a feature may import only its
  declared entry files (`featureEntries` in the lint config; no barrel `index.ts`, which would pull
  stylesheets and lazy panels into importers). Inside a feature, anything goes. Studio gets
  `source-layers` too, with its base folders (`project`, `source`, `collaboration`, `roles`) as a
  layer below the features.
- **Baseline:** today's 1,246 violating imports (to 515 files) go into a checked-in list that may only
  shrink; a new violation fails lint. Counted with the audit script in §6.
- **Cycles:** a `node:test` suite builds the same graph and fails on any import cycle not in its
  baseline (43 today).
- **Measure:** baseline size, reported by the gate, falling release by release.

### Stage 9: Studio browser suites nightly

- **Goal:** 86 of 91 Studio browser files run nowhere; `docs/enforcement.md` cites one of them as a check.
- **Change:** the nightly workflow starts the fixture site (as Candidate does) and runs every
  `*.browser.ts`; failing files are fixed or deleted with your approval, never skipped silently.
- **Measure:** browser suites run per night, 5 → 91.

### Stage 10: affected tests at finish and push (needs D3)

- **Tiers and targets:**

| Tier | When | Runs | Target |
|---|---|---|---|
| Edit | after each agent edit | format, lint, scan on the file | ≤10 s |
| Finish | `check:changed`, agent stop | changed-file checks, tsc incremental, Studio check if touched, **affected suites** | ≤3 min |
| Push | `git push` | static checks + affected suites; full gate for `main` and release tags until stage 6 proves 0 misses | ≤5 min (full: ~10 min after stage 1) |
| Pull request | CI | full suites on Linux, static, Studio on Linux | ≤10 min wall |
| Main and nightly | push to `main`, schedule | full suites on macOS and Windows, soaks, Studio browser, integration scripts | ≤45 min |
| Release | `release:ship` | Check and Candidate green on the commit (as today) + last nightly green | as today |

### Stage 11: CI cost

- Build once per OS and hand `dist/` to its four shards (today 12 clean builds per run, plus 3 in the
  Studio jobs and 1 static).
- Studio verify runs 3× in Check and again in Candidate: keep Linux in Check, the rest nightly.
- Pull requests: Linux full; macOS and Windows full on the push to `main` and nightly (D7).

### Stage 12: split the god files

- One file per change, by responsibility, with the move tool (`scripts/move/moveSources.mts`) so
  every reference follows; suites unchanged and green before and after. Order: `electron/main.ts`,
  `agentHost.ts`, `aiStore.ts`, `appsRpc.ts`, `useDesktopComponentCanvas.ts`, `VariablePicker.tsx`,
  `conditionalValue.ts`. Different files: these can run in parallel, one agent each.

### Stage 13: better tests (needs D8)

- Replace a source-regex suite only when a behaviour test or a lint rule covers the same rule, and
  prove it: break the behaviour on purpose, show the new test fails, then restore. Replace each count
  pin with the set or list check it stands for.

### Stage 14: docs

- Split `docs/contracts.md` (3,700 lines, 52 sections) into `docs/contracts/<area>.md` with an index;
  two test strings name its path (`markdownFidelity.test.js`, `instructionsContract.test.ts`).
- Move finished trackers and audits to `docs/archive/` (`editor-core-tracker.md`,
  `architecture-consolidation.md`, `regression-audit.md`, `build-failure-audit.md`,
  `i18n-inventory.md`, `release-speed.md`, `design-mode/canvas-proposal.md`), updating
  `scripts/move/moveSources.mts`'s `HISTORICAL` set and `docs/archive/README.md`.
- Studio docs that ship to users were reported, not edited: `studio/docs/ai-chat.md` states limits that
  look old (20 chats, 4 images; the shared `shared/properties/ai/aiLimits.ts` has 500 and 16), `studio/README.md:90` says no other sign-in
  providers ship (four do), `studio/docs/architecture.md:80,118`. `README.md:162` says Node 18+ while
  `package.json` needs 22.18 to develop.

## 5. Decisions for you

| # | Decision | Recommendation |
|---|---|---|
| D1 | Keep the `shared/` assertion-average floor (0.57) in the policy scan? | **Remove it.** It fails merges of two branches that each passed, and it is met by restating checks. Keep `no-compound-assert` and review for assertions that can fail |
| D2 | Add a nightly workflow and move soaks and scale suites to it (stage 1)? | **Yes.** Biggest, safest speedup |
| D3 | Once selection shows 0 misses for two weeks, let push and finish run affected suites (full gate stays for `main` and tags)? | **Yes** |
| D4 | Replace the IPC handler count pin (349) with a reviewed channel list? | **Yes:** keep the "every channel has a parser" check, and make new channels visible by a checked-in channel list a reviewer reads, instead of a number |
| D5 | Raise what installed clients accept for Studio releases (for example 128 MB / 20,000 files) in the next release, and when to raise the target? | **Yes, next release;** raise the target three months later |
| D6 | Adopt any of `docs/file-limit-proposal.md` (line or complexity budgets)? | **No.** Use the feature-boundary and cycle checks; at most a complexity *warning* later |
| D7 | Run macOS and Windows suites on `main` pushes and nightly rather than on every pull request? | **Yes,** once stage 2 has brought Windows flakes down |
| D8 | Allow replacing source-regex and count-pin tests when a proven behaviour test or lint rule covers them? | **Yes,** with the break-it proof in each change |
| D9 | Hook change: Studio's whole check at finish only, not after every edit (stage 5)? | **Yes** |
| D10 | Move finished trackers and audits to `docs/archive/` and split `contracts.md`? | **Yes** |

## 6. Method and open items

- Audit scripts (scratch, re-runnable): import graph, boundary baseline and cycles in the session
  scratchpad `structure-audit/` (`graph.mjs`, `split.mjs`, `baseline.mjs`); release size via
  `buildRelease` after `npm --prefix studio run assemble`; kit inputs via an esbuild metafile.
- `npm run check:changed` on this branch (docs, Studio and test edits) took 61 s, most of it
  Studio's check.
- **Not verified:** the per-edit hook's duration; first-attempt failures of re-run CI jobs (the API
  keeps only the last attempt); test-to-module coverage (name matching, a lower bound); the
  stacki.build demo's 20,000,000-byte file limit (it lives in another repository); the Node version
  opened sites need.
- The gate log covers 1,606 suites; the tree now has 1,611.
