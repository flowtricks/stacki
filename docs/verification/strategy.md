# Strategy: close the verification loop

**Status: proposal for review.** This document is the argument; `feature-map.md`, `evidence.md`, `integrity.md`, and `roadmap.md` are the implementation constraints.

## 1. Thesis

Stacki is already strong at the wide end of the inverse trust pyramid: the codebase constrains what can be written, and static analysis holds most of the written rules. The narrow middle tier — verification against the running system — is the weak one. The repository has excellent runtime harnesses, but they are exhibits:

- the Style-panel soak is opt-in behind `STACKI_SOAK`;
- the Design-mode soaks are macOS-only and skip on a clean Check runner because the fixture's `node_modules` is not installed;
- the integration flows under `test/integration/` are manual scripts;
- the gate has no machine-readable report and no commit-level record of what was verified.

The result is a loop where the strongest oracle is the least default, and where the checks that judge a change can be edited by the same change. The next investment is not more lint. It is to make runtime evidence **cheap, default where it matters, reproducible, and tamper-resistant**.

The two sources behind this plan:

- Lauren Tan, [“All Code Is Slop (Except Mine)”](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine) ([transcript](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine.md)): the inverse trust pyramid, code as memory, a feature map with a CLI and screenshots, property and formal verification, and turning each correction into a check.
- The Claude Code team, [“How the Claude Code team thinks about verification”](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/): E2E first, property and differential tests, a `verify` skill, checks that cannot modify themselves, verification stamps with an observe mode, and testing the checks against the bugs that mattered.

Every recommendation below is adapted to this repository; neither source is copied.

## 2. What already works

| Layer | What exists | Why it matters |
|---|---|---|
| Codebase constraints | `shared/` Parse-don't-validate contracts; 117 typed IPC channels; `PREFLIGHT_CHECKS: Record<OperationTag, …>`; branded types; `source-layers` lint | A new operation cannot forget to declare its pre-flight policy; the compiler carries the contract. |
| Static analysis | Strict `tsc`; custom ESLint rules; policy scan; assertion density; adapter-surface ratchet; `test-timing` with an expiring allowlist | Most of `AGENTS.md` is held by a machine, not by memory. |
| Verification craft | Round-trip corpus with `expectations.json`; editor-core simulator with nine invariants; seeded generators; `soakInvariants`/`panelRecorder`; `STACKI_SOAK_RENDERER_REV` | The repo already knows how to test properties and how to test the test. |
| Enforcement map | `docs/enforcement.md` maps each rule to the mechanism that holds it | The “review” rows are a ready-made backlog for the next checks. |
| Gate hygiene | Sharding, quarantine with owner/expiry, `test-timing`, gate files protected from agents, `gateMarker` | The gate is unusually honest about what it does and does not hold. |

These are not the problem. They are the reason the remaining gaps are worth fixing rather than rebuilding.

## 3. The gaps

| # | Gap | Evidence in the tree | Consequence |
|---|---|---|---|
| 1 | The real app is not on the default path. | `test/renderer/style/stylePanelSoak.test.js` says jsdom passed while people kept finding bugs, then gates itself behind `STACKI_SOAK`. The Design-mode soaks are `phase: 'alone'` but call `soakUnavailableReason`, which needs `studio/test/fixtures/site/node_modules`; `check.yml` does not install it (`candidate.yml:249` does, for Studio). Ten suites use `runSoak`. | CI can be green with a broken canvas, Style panel, or Design-mode data path. The jsdom/stub model is the only thing checked. |
| 2 | No feature map or verify entry point. | Thirty-one folders under `src/features/`; tests mirror source folders, not user journeys. `docs/error-proofing.md` follow-up 9 says the compile-recovery path is “not verified end to end.” `docs/regression-audit.md` is a manual one-off. | An agent asked to fix publishing must guess which of 1,588 test files and ten soak suites matter. Verification is not reusable across requests. |
| 3 | Checks can be weakened by the change they judge. | `.github/CODEOWNERS` says review is “requested, not required.” CI checks out the PR head and runs the PR's tests. No test-integrity check exists. `docs/regression-audit.md` rediscovered 86 removed test titles and 13 sweeping commits by hand. | A PR can delete the failing test, broaden a known-failure regex, or add an expectation and go green. |
| 4 | Evidence is ephemeral. | `runTests.ts` prints failures and slow suites but writes no report. The soak writes `report.json` and screenshots only in opt-in runs. `gateMarker` proves a tree passed, not what was exercised. | “What was verified for this commit?” cannot be answered from the repository. |
| 5 | Core correctness is example-heavy; product time is ambient. | The round-trip corpus is fixed; the simulator and prop-model tests use hand-rolled PRNGs without shrinking; the tracker's differential run over 4,007 pages was one-off. About 540 timer calls live across `src/`, `electron/`, `shared/` (176 renderer files); pure controllers inject a clock, feature hooks do not. | The next parser or timing bug is found by a user. The known soak failures (SP-03, SP-12) are this class. |
| 6 | The verification environment is not self-describing. | A check run in this review failed with missing voice dependencies and a stale `dist/`; `#dist/...` tests failed until `npm ci` and the post-install build ran. | An agent cannot tell “the code is wrong” from “the checkout is not ready”; it spends its retry budget on the environment. |

Secondary: 31 suites assert on source text to prove wiring. `test/helpers/sourceText.js` documents the blind spots. These are guardrails, not behavior; they should be lint/AST or a real host harness where possible, and explicitly allowlisted elsewhere.

## 4. Target model

```
┌──────────────────────────────────────────────────────────────────┐
│ Codebase constraints                                             │
│  typed contracts, parse-don't-validate, preflight declarations,  │
│  scheduler port, feature map as a typed registry                 │
├──────────────────────────────────────────────────────────────────┤
│ Static analysis                                                  │
│  tsc, ESLint, policy scan, test-integrity, report parsers        │
├──────────────────────────────────────────────────────────────────┤
│ Runtime verification                                             │
│  short real-app smoke in PR  +  full soak / simulator nightly    │
│  feature scenario -> report.json + screenshots                   │
├──────────────────────────────────────────────────────────────────┤
│ Evidence                                                         │
│  gate report, verify report, `Verified:` stamp, CI artifact      │
├──────────────────────────────────────────────────────────────────┤
│ Human review                                                     │
│  short rubric, evidence-first, base-branch rules                 │
└──────────────────────────────────────────────────────────────────┘
```

The loop is deliberately narrow at the bottom. A human should spend attention on “is this the right behavior and is the evidence sufficient?”, not on reconstructing what ran.

## 5. Principles

1. **Evidence before implementation.** A change starts with a feature-map entry and a scenario that should pass. The implementation is done when the scenario and its failure path pass.
2. **The running app is the oracle.** jsdom and stubs are fast and useful; they are not the final word for layout, focus, scrolling, canvas, or data writes. The soak exists because they were not enough.
3. **Fast in the PR loop, thorough nightly.** A short smoke belongs in every relevant PR; the full matrix belongs in a schedule. Slow tests that agents skip are worse than no tests.
4. **Checks are part of the change contract.** A change may adjust a check, but not silently. Protected paths and a test-integrity diff make the adjustment visible and reviewed.
5. **Failures must diagnose.** Every runtime failure names the feature, the step, the action, the expected result, the observed result, and the artifact. A timeout with no step is not a verification result.
6. **Time and IO are dependencies.** Pure controllers take a clock and a port. Feature state that uses ambient timers is harder to test and more likely to race.
7. **Debt is visible and priced.** A known failure has an owner, a reason, a reproducer, and an expiry. A permanent “known failure” is a permanent hole.
8. **Test the checks.** A periodic defect-injection catalogue and mutation run measure recall, not just activity.
9. **Reproducibility is a requirement.** A fresh clone plus the documented install must reach the same check verdict. If `dist/` must exist first, the check says so and builds it, or fails with one instruction.
10. **Prose is for rationale.** Counts and schemas are generated or parsed; invariants live in checks. (The `testDiscovery.ts` comment that says “About 290 today” while the tree holds 1,588 test files is the small version of this problem.)

## 6. Decisions

The full ADRs are in [decisions.md](./decisions.md). The short version:

| ID | Decision | Why |
|---|---|---|
| D1 | The feature map is the source of truth for runtime coverage. | It gives requests, agents, and reviewers one vocabulary and one grading rubric. |
| D2 | Extend the soak harness; do not add a new E2E framework. | `soakLaunch`/`soakDriver` already use real input, isolated data, and invariants. |
| D3 | A short smoke in relevant PRs; the full matrix nightly. | E2E is valuable but slow and timing-sensitive; running it everywhere trains reruns. |
| D4 | Version the report schema and stamp commits; observe before enforcing. | Evidence is useless if it is ad hoc; enforcement before calibration produces false positives. |
| D5 | Checks read from the base branch; test changes need a `Check-change:` trailer. | A change cannot be the only judge of itself. |
| D6 | Known failures are debt with owner/expiry; no broad pattern suppression. | A pattern match can hide a new defect under an old summary. |
| D7 | Property tests at serialization boundaries; no TLA+/Lean for UI. | The simulator already covers the hard state machine; UI formal proofs would not pay for themselves. |
| D8 | A scheduler port and a timer ratchet. | Time is the main source of flaky UI tests and real panel races. |
| D9 | The verification environment is reproducible from a clean checkout. | A check that fails on a fresh install teaches agents to distrust the gate. |

## 7. What we deliberately will not build

- A second test runner or a generic Playwright suite that ignores the existing harness.
- Full E2E on every PR for every feature.
- Coverage percentage as a target; feature runtime coverage is the better measure.
- Screenshot pixel diffing as the primary assertion. Screenshots are for diagnosis; invariants are for pass/fail.
- TLA+/Lean for the UI. The editor-core simulator is the right level of formal-ish for this codebase.
- A permanent allowlist for a real test failure. Infrastructure flakes get a signature with an expiry; test failures get fixed or deleted with a reason.
- More prose that repeats the same rules. If a rule cannot be checked, the enforcement map says so; the answer is a check or an API change, not a longer document.

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| E2E is slow and flaky, so agents skip it. | One boot per feature, short smoke under ~90 s, diff-triggered, nightly for the matrix. Invariants, not sleeps. |
| Fixture installation is heavy (the site is ~450 MB with `node_modules`). | Cache the fixture install by lockfile in CI; install lazily for `verify`; do not install it on every `npm ci`. |
| Feature map drifts from code. | A policy test requires every `src/features/*` folder to have an entry or a reason; every scenario path must exist; `lastVerified` comes from the runner. |
| Test-integrity blocks legitimate changes. | Trailer plus owner approval, not a blanket ban; renames detected by content hash; observe mode first. |
| Stamps become ceremony. | Start with observe, measure coverage, enforce only on protected paths. The gate is the proof; the stamp is the index. |
| The timer refactor is large. | Ratchet: no new bare timers in features; convert the sites behind known soak failures first. |
| The project already has a long gate. | Do not add the full soak. Add a smoke and a report; remove stale checks as part of the same work. |

## 9. Definition of done for this strategy

- A feature owner can name the journey, the scenario, and the evidence for a change without opening the diff.
- A clean checkout reaches a passing `npm run check:changed` with one documented setup path.
- A PR that deletes a test or weakens a known-failure entry cannot go green without a reviewed trailer.
- The real app runs in CI on a schedule and in a short smoke on relevant PRs; a skip is visible.
- A failure report says which step failed and shows the observed state.
