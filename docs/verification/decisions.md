# Decision records

**Status: proposal.** These are the one-way doors in the verification plan. Each is short on purpose: context, decision, alternatives, consequences. A decision is revisited only when the consequence it accepted stops being acceptable.

## ADR-001: The feature map is the source of truth for runtime coverage

**Context.** The repository has a module map (`docs/codebase.md`) and a test map (`test/README.md`), but no user-journey map. Requests arrive in user language; tests are organized by source folder. The gap is where verification gets skipped.

**Decision.** A machine-readable `docs/verification/features.json` names each user journey, its owner, entry points, selectors, steps, outcomes, failure outcomes, fixture, scenario, and evidence. A generated Markdown index is for people. A policy test requires every `src/features/*` folder to have an entry or a written `whyNoRuntime`.

**Alternatives.** (a) Keep the test-folder map; it answers “where is the test”, not “what proves the journey.” (b) Put the map in a spreadsheet or an issue tracker; it drifts and cannot be tested. (c) Generate the map from tests; tests encode implementation steps, not user goals.

**Consequences.** A new feature needs a map entry before it is “done.” The entry can be `proposed` with `whyNoRuntime` while the runtime harness is built; the gap is visible. The map is a maintenance cost; the coverage test and owner keep it honest.

## ADR-002: Extend the soak harness; do not add a new E2E framework

**Context.** `test/helpers/e2e/soakLaunch.js` starts the real main process, a private Vite server, the fixture's Astro server, and a hidden window; `soakDriver.js` sends real input at real coordinates; `panelRecorder.js` records painted frames. It already isolates userData, the keychain, and processes. A new framework would re-solve those problems and split the knowledge.

**Decision.** `npm run verify` wraps the existing harness. New scenarios are modules under `test/integration/features/` that reuse `runSoak`, `soakDriver`, and the fixture registry. Playwright stays Studio's tool and the existing integration scripts' tool; it is not the Desktop runner.

**Alternatives.** (a) Playwright for Desktop; it cannot drive Electron's `sendInputEvent` and frame recording the same way, and it would duplicate the process cleanup. (b) A new custom runner; no benefit over the existing one.

**Consequences.** The verify runner inherits the soak's fixture and process costs. It also inherits its hard-won isolation, watchdogs, and evidence recorder. A future Playwright migration is possible but must replace the harness, not sit beside it.

## ADR-003: A short smoke in relevant PRs; the full matrix nightly

**Context.** The Style-panel soak exists because jsdom missed real bugs. It takes 2–3 minutes, half of it Astro starting. Running the full soak on every PR would slow the loop and make timing flakes a merge blocker; running it never has already let the real-app path disappear from CI.

**Decision.** A `verify-smoke` job runs one or two scenarios (Style panel, Design-mode copy safety) on macOS for PRs that touch the affected paths, under ~90 seconds after warm-up. The full matrix (Style soak, Design-mode soaks, crash recovery, long simulator seeds) runs nightly and on demand. A skip for a feature that claims a scenario is a failure.

**Alternatives.** (a) Full soak on every PR; too slow and too flaky. (b) Nightly only; the PR loop stays blind. (c) Run on every PR but ignore failures; worse than not running.

**Consequences.** Two verification tiers with different expectations. The smoke must stay fast and deterministic; if it grows, cut scenarios rather than letting agents skip it.

## ADR-004: Version the evidence report and stamp commits; observe first

**Context.** The gate prints failures but keeps no report. The soak writes a report only when opt-in. A reviewer cannot answer “what was verified for this commit?” without reading logs.

**Decision.** `npm run verify` writes `report.json` with a versioned schema, steps, expected/observed, artifacts, environment, and seed. `npm test -- --report` writes a gate report. A commit may carry `Verified: gate`, `Verified: verify:<feature> …`, or `Verified: none — <reason>`. Start in observe mode; enforce only for protected paths after calibration.

**Alternatives.** (a) No stamp; the report is enough for CI but invisible in `git log`. (b) A separate database/dashboard; more infrastructure than the loop needs. (c) Enforce immediately; false positives would teach authors to bypass.

**Consequences.** Two artifacts (human output, machine report) must stay consistent. The stamp is an index, not a signature; the report is proof. A missing artifact is a warning, not a silent pass.

## ADR-005: Checks read from the base branch; test changes need a trailer

**Context.** A pull request can delete a test, add a `.skip`, broaden a known-failure pattern, or raise an allowance. CI runs the PR's tests. CODEOWNERS requests review but does not require it.

**Decision.** The review rubric and the protected-path list are read from the merge base. A `test-integrity` check compares test inventory and allowlists with the merge base. Removing or weakening a check requires a `Check-change:` trailer and a code-owner approval. Protected paths require the owner's review via branch protection.

**Alternatives.** (a) No test edits allowed; impossible, because behavior and tests move together. (b) Review-only; the manual regression audit found 86 removed test titles, so review misses it. (c) Run the base branch's full test suite against the PR; often impossible when APIs change.

**Consequences.** Some legitimate changes will need a trailer and an approval. That is the point: the exception is visible. False positives are tuned in observe mode.

## ADR-006: Known failures are debt with an owner, expiry, and reproducer

**Context.** `expectations.json`, `KNOWN_FAILURES`, `quarantine.json`, and `knownFlakes.mts` tolerate failures in different shapes. Some have no owner or expiry; a broad pattern can hide a new defect under an old summary; `wall-clock-bound` is a test failure with a permanent rerun.

**Decision.** Every tolerated failure has an owner, reason, added date, expiry, issue, and a reproducible command. A deterministic entry that stops reproducing fails (fix landed; delete the entry). A timing-born entry names its seed/throttle. New entries need owner approval. Infrastructure reruns have an expiry; real test failures are never auto-rerun.

**Alternatives.** (a) No known failures; the gate would be red on day one for real debt. (b) Permanent allowlists; they become invisible. (c) Pattern-only entries; they suppress too much.

**Consequences.** More metadata and an expiry review. The payoff is that every accepted defect is visible and priced, which is the repository's stated debt policy.

## ADR-007: Property tests at serialization boundaries; no TLA+/Lean for UI

**Context.** The round-trip corpus and the simulator are strong, but property generation is bespoke and shrinking is missing. The talk's formal-verification examples (TLA+, Lean) are tempting, but the editor-core state machine already has a deterministic simulator with nine invariants.

**Decision.** Invest in property tests for the boundaries where bytes and models meet: parse/serialize identity, idempotency, one-edit diff, undo/redo, save/read, prop model round trip. Standardize one seeded generator and a reducer; use the existing simulator for long seeded runs. Do not add TLA+/Lean for UI behavior.

**Alternatives.** (a) TLA+ for the save queue; possible, but the simulator already tests the queue with seeds and invariants. (b) Lean for a layout algorithm; the UI is not a proof-shaped problem. (c) No properties; examples keep missing the same edge classes.

**Consequences.** The parser/writer gains generated coverage and minimal repros. The simulator remains the formal-ish tool. If a concurrency protocol emerges that the simulator cannot model, revisit TLA+ for that protocol only.

## ADR-008: A scheduler port and a timer ratchet

**Context.** There are about 540 timer calls in `src/`, `electron/`, and `shared/`; 176 renderer files use `setTimeout`/`setInterval`. Pure controllers already take a clock (`canvasRecovery`), and `auditReveal` takes a `Schedule`. Feature hooks use ambient timers, which makes tests wait on the clock and the soak flaky.

**Decision.** Introduce one `Scheduler` port (`setTimeout`, `clearTimeout`, `now`, `requestFrame`) with a default adapter and a test adapter. Add `stacki/no-ambient-timer` for `src/features/**` and `src/app/**` with an expiring ratchet allowlist, modeled on `test-timing`. Convert the sites behind known soak failures first.

**Alternatives.** (a) Keep ambient timers and rely on `waitFor`; it works until the product's timing changes. (b) Ban all timers at once; too large and would stall. (c) Fake global timers in tests; hides the product dependency.

**Consequences.** A new timer must justify itself; existing sites are visible and shrink over time. The UI becomes testable with a fake clock, and the soak's timing failures lose a source.

## ADR-009: The verification environment is reproducible from a clean checkout

**Context.** A check run in this review failed with a hundred type errors: missing `@huggingface/transformers` and `onnxruntime-web`, a partial `dist/`, and tests importing `#dist/...` modules that were not built. `npm ci` and the post-install build fixed it. The errors looked like code failures but were environment failures.

**Decision.** A fresh clone plus the documented install must reach the same check verdict. `check:changed` preflights `dist/` (or builds its prerequisites) and fails with one actionable instruction. CI uses the same path. The verification report records the build/tree it read.

**Alternatives.** (a) Document “run build:runtime first”; agents will still miss it, and the error is misleading. (b) Make every test import source instead of `dist`; the build is part of the contract and some suites load the built artifact. (c) Ignore it; the retry budget gets spent on the environment.

**Consequences.** The check is slightly slower when it must build. In exchange, “red” means the code, not the checkout, and an agent can tell the difference in one line.
