# Review rubric

**Status: proposal.** This is a one-page rubric, read from the base branch, for a human or an agent reviewing a change. It is intentionally short. The long rules live in `AGENTS.md` and `docs/enforcement.md`; this page asks whether the change was **validated** and **verified**, not whether it is stylish.

## Before reading the diff

Ask for the evidence first:

- the feature-map entry (`docs/verification/features.json`) and its user outcome;
- the failing test or scenario before the fix;
- the `npm run verify` report for the affected journey, or the gate report for a contract change;
- the `Verified:` trailer and its artifact link;
- a one-line statement of what was **not** verified and why.

If none of those exist, the change is not ready for review. “I ran it locally” is not evidence; the report is.

## Ten questions

| # | Question | What good looks like | What is a must-fix |
|---|---|---|---|
| 1 | Which user journey does this change serve? | A feature-map ID and an outcome a person can see. | No journey, or a journey whose outcome is only an implementation detail. |
| 2 | What failed before the fix? | A test or scenario that is red on the base and green on the change, or a reproduction that becomes a test. | A fix with no failing case, or a test written after the fix that would pass without it. |
| 3 | Which failure path was exercised? | Bad input, missing dev server, refused write, conflict, timeout. | Only the happy path for a boundary, error, or recovery change. |
| 4 | Where is the evidence? | `report.json` with steps, expected/observed, screenshot; gate report for a non-visual change. | A screenshot with no assertion, or a report that names no step. |
| 5 | Does this touch a gate, test, expectation, or known failure? | A `Check-change:` trailer and an owner approval; the reason is in the body. | A removed test, a new `.skip`, a broader known-failure pattern, or a raised allowance with no trailer. |
| 6 | Does it add a boundary input? | A parser at the boundary, a negative-space test for each bad shape, and bounds. | `JSON.parse` cast and trust, `any`, an unbounded string/array, or a missing rejection path. |
| 7 | Does it add a timer, clock, random source, or IO? | A scheduler/port dependency, or a stated reason the ambient API is correct here. | A new bare timer in a feature, an unseeded random, or a test that sleeps. |
| 8 | Does it change a one-way door? | A written decision: schema, wire format, public API, trust boundary, deployment. | A silent schema/wire change, or a migration with no old-data story. |
| 9 | Does it remove or rename a test? | A `Check-change:` trailer and a reason; content-hash moves are fine. | A deleted test with no reason, or a test replaced by a weaker one. |
| 10 | What was not verified? | An explicit statement and the residual risk. | A claim of “all tests pass” when the runtime scenario did not run. |

## Reading the evidence

A verify report is read top-down:

1. **Feature and status** — does it name the journey and say `passed`?
2. **Steps** — does the action match the user's steps, and does each have an expected and observed state?
3. **Failure path** — is there a step that exercises the bad path, or a `failureOutcomes` list that was checked?
4. **Console/network/harness errors** — are they empty? A harness error is not a pass.
5. **Files written** — are they the files the change should write, and only those?
6. **Artifacts** — open the screenshot for the failed or critical step; it is for diagnosis, not a pixel check.

If the report says “skipped”, the review is not done. A skip for a feature that claims a scenario is a harness failure.

## Findings

Use four labels:

- **must-fix** — correctness, safety, data loss, a missing failure path, or a weakened check.
- **should-fix** — a likely bug, a missing edge case, a test that cannot fail, a confusing contract.
- **nit** — style, naming, a comment, a better structure.
- **pre-existing** — a real issue that this change did not introduce. Do not hold the author responsible; file it or note it.

Do not stack reviewers to improve recall. One reviewer, multiple rounds, carrying earlier findings forward. If the third round is still failing, stop and bring in a human; the agent has had its budget.

## The base-ref rule

The rubric is read from the base branch or the merge base, never from the pull request's changes. A pull request cannot edit the questions that judge it. If the rubric itself needs a change, that is a separate, reviewed change to the base.

## Done

A change is done when:

- the feature map entry exists and its outcomes are met;
- the scenario and at least one failure path pass;
- the report and screenshots are attached;
- a `Verified:` stamp names what ran (or `none` names the reason);
- the reviewer has no must-fix findings.

“All tests pass” is not the definition of done. The tests must be the ones that would catch this change being wrong.
