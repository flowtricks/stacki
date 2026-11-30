# Check integrity: the judges must not be judged by the change

**Status: proposal.** This document defines the checks that keep the verification layer honest. It is the part most likely to be uncomfortable, so it is deliberately explicit about what is protected, what a legitimate exception looks like, and how the rule is rolled out.

## 1. Why

The repository already protects the gate files from agents: an edit to `AGENTS.md`, `eslint.config.mjs`, `scripts/gate/`, `.githooks/`, or a tsconfig asks for a human (`scripts/agent/core.mts`). That is a strong guard, but it is not the whole threat model:

- a human or a non-agent tool can change a test and the source in one commit;
- CI checks out the pull request's head and runs the pull request's tests;
- a test can be deleted, skipped, or made weaker without touching a gate file;
- `expectations.json`, `KNOWN_FAILURES`, and `testTimingAllowlist.json` can grow without an owner;
- a broad pattern in a known-failure catalog can hide a new defect under an old summary;
- a stale `dist/` or a missing dependency can make a check fail for environmental reasons, which trains agents to rerun rather than diagnose.

The principle from the Claude Code team is simple: **a change cannot modify the check that judges it.** The implementation in this repository needs to respect legitimate test changes, because behavior and tests move together. The answer is not “no test edits.” It is “test edits are visible, owned, and reviewed in a way the behavior change alone cannot fake.”

## 2. Threat model

| Threat | Current control | Gap |
|---|---|---|
| Delete a failing test | Code review | No automatic detection; `docs/regression-audit.md` found 86 removed titles by hand. |
| Add `.skip`, `.todo`, or `.only` | Code review | No automatic detection in the gate. |
| Add a `KNOWN_FAILURES` or `expectations.json` entry | Code review | No owner, expiry, or new-entry approval. |
| Broaden a known-failure regex | Code review | A new defect can match an old summary. |
| Raise a timing/quarantine allowance | Expiry exists for some | No uniform rule; a new entry can be added without a reason. |
| Edit a gate file | Agent hooks ask; CODEOWNERS requests review | Review is not required by branch protection. |
| Change tests and source in one PR | Review | CI runs the PR's tests, not the base's. |
| Delete or weaken a test with a “refactor” message | Review | No `Check-change:` trail. |
| Stale `dist/` or missing dependency | None | The check fails with misleading type errors. |

## 3. Protected paths

The following are **gate paths**. A change to one is allowed, but it must be a deliberate, reviewed change with a reason:

- `AGENTS.md`, `CLAUDE.md`, `docs/enforcement.md`;
- `eslint.config.mjs`, the Prettier config, `tsconfig*.json`;
- `scripts/eslintPlugin/`, `scripts/policy/`, `scripts/agent/`, `scripts/gate/`;
- `.githooks/`, `.claude/settings.json`, `.codex/`, `.pi/`;
- `.github/workflows/`, `.github/CODEOWNERS`;
- `shared/**/limits.ts`;
- `package.json` and the lockfile;
- test infrastructure that defines pass/fail: `scripts/gate/quarantine.json`, `test/helpers/sourceText.js`, timing/known-failure allowlists;
- the new verification files: `docs/verification/features.json`, the verify runner, the report parser, and the scenario registry.

The existing CODEOWNERS covers most of these. The change is to make the review **required** by branch protection for the protected paths, not merely requested. That is an owner action in GitHub; the repository can document the requirement and a workflow can check the review decision, but it cannot grant itself branch protection.

## 4. Test integrity check

A new check, `test-integrity`, runs in CI on every pull request. It compares the pull request with the merge base (`git merge-base HEAD origin/main`) and fails on:

1. a removed test file;
2. a removed test title (a `test('…')` or `describe('…')` that no longer exists by name), unless a matching title appears in a renamed file with the same body hash;
3. a new `skip`, `todo`, or `only` in a test file;
4. a new entry in `test/corpus/expectations.json`, a new `KNOWN_FAILURES` entry, or a new `testTimingAllowlist`/quarantine allowance;
5. an increased count in an allowlist entry;
6. a removed assertion in a protected suite, where the suite's own test count and named checks can be parsed;
7. a changed fixture that a scenario uses, without a new fixture version.

The check does not fail on:

- a new test, a renamed test with the same body, or a moved file (content hash matches);
- a test deleted because the behavior was deleted, if the change carries a `Check-change:` trailer and the owner approves;
- a snapshot/fixture update that is the point of the change, with the same trailer.

### The trailer

```
Check-change: remove the obsolete `firstStylesPanel` case; the lane it tested was deleted
```

The trailer goes in the commit body, not the subject. The commit-msg hook already requires a typed subject and a body; this adds one line. For a multi-commit PR, the trailer may be in any commit or in the PR body; CI reads both. A `Check-change:` trailer without a code-owner approval is still red.

A second trailer, `Test-change:`, is not needed. One name is easier to learn and to query.

### Base-ref rule

The review rubric and the integrity check read from the base branch, never from the pull request's changes. The Claude Code team's REVIEW.md rule is the model: a PR cannot loosen the rubric that judges it. Concretely:

- `docs/verification/review.md` is read from `origin/main` (or the merge base), not from the PR head;
- the test-integrity list of protected paths is read from the base;
- the PR's own changes to those files are the thing under review, not the rule.

This is cheap in CI and closes the “change the rubric in the same PR” hole.

## 5. Known-failure and debt ledger

The repository already has three forms of tolerated failure:

- `test/corpus/expectations.json` — a round-trip fixture that currently fails;
- `KNOWN_FAILURES` in the Style-panel soak — a catalogued defect the run may still show;
- `scripts/gate/quarantine.json` — a suite whose failure is tolerated (owner, reason, two red run URLs, expiry at most 7 days);
- `scripts/release/knownFlakes.mts` — an infrastructure signature that earns one automatic rerun.

They should share one shape, even if they live in different files:

```json
{
  "id": "SP-03",
  "what": "the panel paints a frame with no controls between two elements",
  "invariant": "blank-panel",
  "scenario": "style/panel-edit",
  "seed": 1234,
  "expected": "at most 1 occurrence",
  "owner": "style",
  "reason": "selection shows the new element before the canvas answers",
  "added": "2026-11-01",
  "expires": "2027-01-31",
  "issue": "#1234",
  "reproduce": "npm run verify -- --feature=style/panel-edit --seed=1234"
}
```

Rules:

- an entry without an owner, reason, expiry, and reproducer is invalid and fails the gate;
- an expired entry fails the gate;
- a new entry needs owner approval (CODEOWNERS) and a `Check-change:` trailer;
- a deterministic entry that stops reproducing fails the gate (“delete the entry; the guard is now permanent”), the same discipline as `expectations.json` today;
- a timing-born entry may report “did not show this run”, but it must name the seed/throttle and a deterministic scenario where possible;
- a broad pattern is not a ledger entry. Match on the invariant plus a specific scenario/step/seed; if the summary is the only key, the entry is too weak;
- the release `knownFlakes` list is for infrastructure only. `wall-clock-bound` is a test failure, not infrastructure; it gets an expiry and a fix, not a permanent rerun.

The debt ledger is the honest version of “we know and we accept.” A known failure that nobody owns is a bug with better branding.

## 6. Flake policy

The test-timing scan is a strong guard; keep it. The policy around it needs the same discipline:

- **A red test is a real failure until proven otherwise.** Do not auto-rerun a test in the default loop.
- **Infrastructure only** earns a rerun: registry/network 5xx, runner lost, display never started. Each signature has an owner and an expiry; a signature that repeats after one rerun stops.
- **Two reds on a loaded runner** → quarantine with owner, reason, two red URLs, and an expiry of at most 7 days. Never quarantine a correctness, safety, or data-write suite (the existing `PROTECTED_SUITE_PATTERN`).
- **Root cause or delete.** If the cause cannot be found in the window, delete the test and write down why; a flaky test that stays teaches agents to retry.
- **A wall-clock bound is a test-design failure.** Use `waitFor`, a held save, a counted operation, or a bound scaled by a calibration measured in the same run. The existing `test-timing` allowlist is the ratchet; do not grow it.

## 7. Review rubric

`review.md` is a one-page rubric. It is read from the base branch and linked from the PR template. It asks:

1. Which feature-map entry does this change serve?
2. What is the failing test or scenario before the fix?
3. Which failure path did you exercise?
4. Where is the evidence (`report.json`, screenshots, gate report)?
5. Does this touch a gate, test, expectation, or known-failure entry? Why?
6. Does it add a boundary input? Where is the parser and its negative-space test?
7. Does it add a timer, clock, random source, or IO? Is it behind the scheduler/port?
8. Does it change a one-way door (schema, wire format, public API, trust boundary)? Where is the written decision?
9. Does it remove or rename a test? Is there a `Check-change:` trailer?
10. What did you not verify, and why?

The reviewer tags findings as **must-fix**, **should-fix**, **nit**, or **pre-existing**, the same vocabulary the Claude Code team uses. A must-fix blocks; a nit does not. The reviewer does not stack a second reviewer; one reviewer, multiple rounds, with earlier findings carried forward.

## 8. Check the checks

The integrity layer is only as good as its recall. Two practices keep it honest:

- **Defect injection.** A catalogue of historical bugs (the soak's SP-03/SP-12, the first-tag race, a parser round-trip corruption) is replayed against the current suite on a schedule. The expected result is a red test. `STACKI_SOAK_RENDERER_REV` is the prototype: it serves the renderer as it was at a commit to prove the soak catches the defect. Generalize it.
- **Mutation testing on the core.** Run a small mutation set over `shared/engine`, `shared/page`, and the parser nightly. A surviving mutant is a missing assertion; a killed mutant is evidence the suite has teeth. Start non-blocking; promote only after the baseline is understood.

Measure recall as `injected defects caught / injected defects`, not as “tests added.” A test that never fails on a real defect is ceremony.

## 9. Rollout

| Stage | What runs | What blocks |
|---|---|---|
| Observe (2–4 weeks) | Test-integrity reports, stamps printed, review rubric linked, no enforcement | Nothing new; collect false positives and missed cases. |
| Warn | Same, but the PR summary shows a warning and the owner is asked | Nothing; the warning is visible. |
| Enforce protected paths | Test-integrity + required CODEOWNERS + protected stamps | A protected change with a removed test/expectation and no trailer; a protected commit with no evidence. |
| Enforce all | The same, with a documented `Check-change:` path | Any unreviewed weakening; docs-only `Verified: none` remains allowed. |

Do not start in enforce. The first month is for learning which legitimate changes the check flags, and for tuning the protected set so it does not become a tax on refactors.

## 10. Metrics

- **Protected-path review coverage**: PRs touching a protected path with an owner approval / all such PRs.
- **Check-change rate**: PRs with a `Check-change:` trailer / PRs that remove or weaken a check.
- **Debt age**: open known-failure entries past their expiry / all entries (target zero).
- **Flake rate**: red runs that pass on rerun / all runs (target near zero).
- **Recall**: injected defects caught / injected defects.
- **False-positive rate**: integrity warnings a reviewer dismisses as legitimate / all warnings.

A check that flags everything is as useless as one that flags nothing. The metrics exist to tune the check, not to reward activity.
