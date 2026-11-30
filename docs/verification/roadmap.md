# Roadmap: build the loop in stages

**Status: proposal.** This is the implementation order for `strategy.md`. It deliberately starts with the smallest change that makes runtime verification real, then adds integrity, then depth. It does not start with a framework, a dashboard, or a rewrite.

## Sequencing rules

1. **Close the loop before deepening it.** A property test is worthless if no one runs the scenario that would catch the bug.
2. **One pilot feature at a time.** Prove the runner and the evidence on `style/panel-edit` and `design-mode/copy-safety` before mapping thirty-one folders.
3. **Observe before enforce.** New checks report first; only then do they block, and only on protected paths.
4. **Make the environment reproducible first.** A check that fails on a clean checkout trains agents to distrust the gate.
5. **Remove as you add.** Every new check needs an owner and a review date; stale prose and stale allowlists go in the same change.
6. **Prefer the existing harness.** `soakLaunch`, `soakDriver`, `panelRecorder`, `mainHarness`, and `rendererModule` are the foundation. No new E2E framework.

## Phase 0 — Foundations (1–2 weeks)

**Goal:** a clean checkout can run one real-app scenario and produce a report.

| ID | Work | Acceptance | Effort |
|---|---|---|---|
| 0.1 | **Reproducible check environment.** Make `npm run check:changed` build or verify its `dist/` prerequisites, or fail with one instruction. Add a clean-checkout test. | Fresh clone → `npm ci` → `npm run check:changed` passes; a stale `dist/` produces one actionable line, not a hundred `#dist` errors. | M |
| 0.2 | **Feature map v0.** Write `docs/verification/features.json` for the five pilot journeys; generate `features.md`; add the policy test for coverage/schema. | The test fails when a pilot scenario or area is missing; the map parses with bounds. | M |
| 0.3 | **Verify runner skeleton.** `npm run verify -- --feature=<id> [--seed] [--out]`. Wrap `soakLaunch`; one app boot; isolated userData/keychain; hidden window; write `report.json` with step/expected/observed. | `style/panel-edit` passes and fails on a deliberate regression; report names the failing step. | L |
| 0.4 | **Fixture install in CI.** Cache `studio/test/fixtures/site` install by lockfile; fix `soakUnavailableReason`/`cloneModules` so a clean runner can run the scenario. | A CI job log shows the soak actually ran, not “skip”. | M |
| 0.5 | **Short smoke job.** One or two scenarios, under ~90 s after warm-up, on macOS; path-triggered. | A PR touching `src/features/style/**` runs the style smoke; a skip is a failure. | M |
| 0.6 | **Gate report.** `npm test -- --report=<path>` with suites, failures, durations, reproduce command. | A failed suite links to its output tail and command. | S |

**Pilot acceptance:** a deliberate bug (remove the commit on the font-size field) makes `npm run verify -- --feature=style/panel-edit` fail with step, expected/observed, and a screenshot; reverting the bug makes it pass. The same command works from a clean checkout on CI.

## Phase 1 — Close the loop (2–4 weeks)

**Goal:** the real app runs in the PR loop and on a schedule; every protected change has an evidence trail.

| ID | Work | Acceptance | Effort |
|---|---|---|---|
| 1.1 | **Diff-triggered scenarios.** Map changed paths to feature IDs; run only the affected smoke. | `--changed` selects the right feature; an unrelated docs change runs none. | M |
| 1.2 | **Nightly matrix.** Full Style soak, Design-mode soaks, crash recovery, long simulator seeds, large-fixture benchmarks. | A scheduled workflow exists; a red run opens an issue; no auto-rerun of real failures. | M |
| 1.3 | **Design-mode data-safety smoke.** Run the byte-identical check in the PR smoke, not only nightly. | A deliberate write to the original project fails the smoke. | M |
| 1.4 | **Compile-recovery scenario.** Break the page/dev server, see the recovery notice, Undo, return to a good render. | The scenario fails if `onPreviewFailed` is disconnected; report has the notice text. | M |
| 1.5 | **Evidence stamp (observe).** Parse `Verified:` trailers; print coverage; no blocking. | `npm run verification:report` lists commits with/without evidence; no false block. | S |
| 1.6 | **Publish scenario.** Real app + fake host; files and receipt checked. | The scenario fails if the publish button stops calling the bridge. | L |
| 1.7 | **Feature map coverage test.** Every `src/features/*` has an entry or `whyNoRuntime`; every scenario is claimed. | A new feature folder without a map entry fails the policy test. | S |

**Gate:** two consecutive weeks of nightly green (or explained reds), and the short smoke under 90 s p95, before moving to integrity.

## Phase 2 — Integrity (2–4 weeks)

**Goal:** a change cannot quietly weaken the checks that judge it.

| ID | Work | Acceptance | Effort |
|---|---|---|---|
| 2.1 | **`test-integrity` check.** Merge-base inventory; removed tests, new skips, new expectations/known failures, raised allowlists. | A PR deleting a test fails unless it has `Check-change:` and owner approval. | M |
| 2.2 | **Required CODEOWNERS review** for protected paths. | The owner action is documented; a PR touching `scripts/gate/` cannot merge without it. | S |
| 2.3 | **Base-ref rubric.** `docs/verification/review.md` and the protected list are read from the merge base. | A PR editing the rubric does not change the rubric used for that PR. | S |
| 2.4 | **Debt ledger.** Add owner/expiry/reproducer to `expectations.json`, `KNOWN_FAILURES`, and `testTimingAllowlist`; one parser/report. | An expired entry fails; a deterministic expected failure that stops reproducing fails. | M |
| 2.5 | **Flake policy.** Remove permanent `wall-clock-bound` reruns; every infrastructure signature gets an expiry. | No real test failure is auto-rerun; a repeat stops. | S |
| 2.6 | **Review rubric in the PR template.** Ten questions, evidence first, four finding labels. | The template links the rubric; reviewers use the labels. | S |
| 2.7 | **Observe report.** `verification:report` joins stamps, gate reports, and debt; lists false positives. | The report is reviewed weekly for a month. | S |

**Gate:** the false-positive rate of `test-integrity` is understood and below an agreed threshold (say 5%); then enforce protected paths.

## Phase 3 — Depth (4–8 weeks)

**Goal:** the core contracts are checked by properties and a differential oracle, not only examples.

| ID | Work | Acceptance | Effort |
|---|---|---|---|
| 3.1 | **One generator + shrinker.** Replace the copied PRNGs with one seeded generator and a simple reducer, or add `fast-check` with a written justification. | A failing property prints a minimal seed/case. | M |
| 3.2 | **Parser/writer properties.** Parse∘serialize = identity on generated mutations; idempotency; one edit → one-line diff; undo/redo identity; save/read equality. | One seed in the gate; thousands nightly; a new corpus regression on failure. | L |
| 3.3 | **Real corpus nightly.** `STACKI_CORPUS` against a pinned public site or generated large project; publish the report. | The report shows identity and failure counts by shape. | M |
| 3.4 | **Differential vs the last release.** Old and new parser/writer over the same corpus; approved-diff list. | A semantic difference is either fixed or approved with a reason. | L |
| 3.5 | **Scheduler port + timer ratchet.** `Scheduler` with default/test adapters; `stacki/no-ambient-timer` with an expiring allowlist; convert known timing failures. | No new bare timer in `src/features/**`/`src/app/**`; the allowlist shrinks. | L |
| 3.6 | **Defect-injection catalogue.** Historical bugs (SP-03, SP-12, first-tag race, round-trip corruption) replayed nightly; expected red. | Recall is measured; a missed injection becomes a new check. | M |
| 3.7 | **Mutation pilot.** Small mutation set over `shared/engine`, `shared/page`, parser; nightly, non-blocking. | Surviving mutants are triaged; the score is tracked, not gated. | L |

## Phase 4 — Operate (ongoing)

**Goal:** the verification layer stays worth running.

- Weekly review of the verification report: evidence coverage, flake rate, debt age, false positives.
- Monthly pruning: remove checks that no longer catch anything; lower allowlists; retire `deprecated` features.
- Quarterly re-read of `docs/enforcement.md`: every “review” row either becomes a check/API change or keeps a written reason.
- After a miss: add a check or a scenario, not a paragraph. If the miss was found only in production, add the defect to the injection catalogue.
- Keep the gate time bounded; if the smoke exceeds its budget, cut scenarios rather than letting agents skip it.

## Metrics

| Metric | Definition | Baseline (proposed) | Target |
|---|---|---|---|
| Feature runtime coverage | Features with a passing scenario / all active features | 0 with the map, ~3 harnesses | 100% of protected features |
| Evidence coverage | Protected commits with a `Verified:` stamp / all protected commits | 0 | 100% |
| Flake rate | Red runs that pass on rerun / all runs | Existing known flakes | < 1% |
| Revert rate | Reverted merges / merges | Not measured | Track; no target until baseline |
| Check recall | Injected defects caught / injected | Ad hoc (`STACKI_SOAK_RENDERER_REV`) | > 80% on the catalogue |
| Time to diagnose | Red to first failed step | Often a stack trace | < 5 minutes with report |
| Debt age | Entries past expiry / all entries | Some allowlists | 0 |

Do not use code coverage as a target. It measures lines executed, not outcomes verified.

## First two weeks (concrete)

1. Add a clean-checkout test and a `check:changed` preflight for `dist/` (0.1).
2. Write the five pilot feature entries and their policy test (0.2).
3. Wrap `runSoak` in `npm run verify` for `style/panel-edit`; write `report.json` (0.3).
4. Install the fixture in a cached CI step; run the style scenario in a `verify-smoke` job (0.4, 0.5).
5. Prove the loop with a deliberate regression: remove the save call, run the scenario, see step 2 fail, restore, see green (0.3 acceptance).
6. Write the gate report (0.6) and the observe stamp parser (1.5) if time remains.

## Risks

| Risk | Early signal | Response |
|---|---|---|
| The smoke is flaky. | Intermittent red on an unchanged tree. | Add invariants; remove the timing assertion; quarantine only with expiry. |
| The fixture install is slow. | CI job exceeds the cache window. | Cache by lockfile; install lazily; one boot per feature. |
| The feature map becomes a second backlog. | Entries with `lastVerified: pending` for weeks. | Owners; weekly report; retire entries that are not journeys. |
| Test-integrity blocks refactors. | Reviewers dismiss warnings as legitimate. | Observe first; `Check-change:` trailer; owner approval. |
| The timer refactor stalls. | New bare timers still land. | Ratchet on new code; convert the known failure sites first. |
| The gate gets slower. | Agents stop running it. | Short smoke; diff triggers; remove old checks; measure p95. |

## Not now

- Full E2E on every PR.
- A visual regression/pixel-diff service.
- TLA+/Lean for UI.
- A generic plugin system for scenarios.
- A dashboard before there is a report.
- A coverage percentage target.
- Rewriting the soak harness or the gate.

## Decision gates

- **Promote observe → enforce** only after the false-positive rate is understood and the owner approves.
- **Add a scenario** only when the journey has a failure outcome and a stable fixture.
- **Delete a check** when it has not caught a real defect in two review cycles and its rule is held elsewhere.
- **Delete a known-failure entry** when the fix lands; the test becomes a permanent guard.
- **Stop the rollout** if the short smoke exceeds ~2 minutes p95 or the flake rate rises; fix the harness before adding features.
