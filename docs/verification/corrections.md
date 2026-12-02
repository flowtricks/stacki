# Corrections ledger

**Status: proposal.** The unit of this plan is not a wave. It is one entry here: a class of mistake that stopped recurring because a mechanism now rejects it at the moment it is written, with the old copies deleted.

The rule comes from the talk this repository's verification work is derived from, and it is the test for every change to the environment: **a recurring correction becomes an API that cannot express the mistake, or a check that rejects it and names the root cause.** A paragraph in `AGENTS.md` is not either of those, and an entry that names only prose is invalid.

**Entry shape.**

| Field | Rule |
|---|---|
| `id` | `C-nn`, stable, never reused. |
| Class | The mistake, in one sentence, as a reviewer would say it. |
| Root cause | Why the code could express it. Not "the agent did not read the rule". |
| Mechanism | `api`, `type`, `lint`, `scan`, `test`, `ci`. Prose alone is not a mechanism. |
| Copies | The existing examples the next change will copy, and the count. Deleted, or listed with an expiry. |
| Closed when | The condition that retires the entry: the class stops recurring and the copies are gone. |
| Evidence | The command, test, or run that shows it. |

**Bounds.** At most 40 entries. An entry with no mechanism is either promoted to a mechanism or deleted with a reason. An entry whose mechanism is later removed returns to `open`, because the class is expressible again.

## Open entries

| ID | Class | Root cause | Mechanism | Copies | Status |
|---|---|---|---|---|---|
| C-01 | A guarded file is changed by a command that names no file (`git checkout -- .`, `git restore .`, `git reset --hard`, `rm -rf scripts/policy`) | The guard matches path names; a whole-tree operation names none, so the command check has nothing to read | `lint` → outcome snapshot: hash the 51 guarded files around each tool call and ask when one changed outside the declared paths (`dx-plan.md` A0) | The ten commands in `dx-review.md` M6, one test case each | open |
| C-02 | A fresh checkout reports dozens of type errors that are not code defects | The root `tsconfig.json` includes `test/**/*`, 710 test files import `#dist/…`, and nothing says the built tree is missing | `ci` → one preflight line naming `npm run build:runtime`, before the type checker runs (`dx-plan.md` P1); a missing root or an unbuilt module with a source is named in one line | One place, the check itself | **closed** — `test/scripts/policy/distPreflight.test.ts`; `mv dist /tmp/x && npm run check:changed` prints one line, 0 TS2307 |
| C-03 | A timer reconciles an imperative host with a declarative UI, and a comment above it explains why this one is justified | There is no port for time, so the workaround is expressible anywhere; the comment makes the next copy look intentional | `lint` → `stacki/no-ambient-timer` forbids `setTimeout`/`setInterval`/`requestAnimationFrame` in `src/features/**` and `src/app/**`; each existing file's count is an expiring allowlist entry, and the diagnostic names the architectural clash, not just the ban (`dx-plan.md` T0) | **248 sites in 177 files** inside the rule's folders (AST count, 2026-12-02), listed in `scripts/eslintPlugin/ambientTimers.json` until 2027-05-31; 155 more in the rest of `src/` and `electron/` are outside the rule | **closed** — `test/scripts/eslintPlugin/eslintPlugin.test.ts`; a new site, a lowered count, or an expired entry fails |
| C-04 | The gate report existed only as a compiled artifact | `dist/` is gitignored, the source was written and lost before a commit, and no check compares what the build can produce with what the tree contains | **Recovery landed:** `test` → `scripts/gate/gateReport.ts` is committed source with a parse test, and `npm test -- --report=<path>` writes the artifact the gate itself produces. The **class** — a source that exists only under `dist/` — is still unguarded; the proposed guard (refuse a stop while a built `.js` has no `.ts` beside it) is a new blocking step and is not proposed. | None in the tree: the recovery folder is deleted; `/tmp/stacki-gate-report-recovery` is outside the repository | **open** (recovery done, recurrence unguarded) |
| C-05 | A soak prints `# skip` and returns, and the run records a pass | The suite's own early return is the only signal; nothing distinguishes "ran" from "declined" | `test` → the verify report marks a claimed scenario that skips as `skipped`, and a skip for a claimed feature fails (`dx-plan.md` N1, V1) | Every suite with an early return: the 11 `alone` suites and the 6 soak suites | open |

## Why these five

They are the classes this review could name with evidence, not the classes that exist. C-01 and C-05 are the ones with recorded incidents (`docs/regression-audit.md` for the sweeps, the `# skip` lines for the soaks). C-02 is the one that costs an agent its first ten minutes on a fresh clone. C-03 is the one the talk's own story is about. C-04 is here because a ledger that only holds wins is not a ledger.

## What is deliberately not an entry

- **The 299-entry timing allowlist.** Its expiry is enforced and capped at 190 days (`daysMax`). The gap — a new entry can be added freely, a below-count is only reported — is `dx-plan.md` A5, but it is a hole in an existing mechanism, not a new class.
- **A required trailer, a blocking test-integrity check, required `CODEOWNERS` review.** No class recurs behind them: the 86 removed test titles the audit found were intentional contract changes, and a solo maintainer cannot approve their own pull request (`dx-decisions.md`).
- **Reviewers missing a defect.** "The reviewer should have caught it" is not a root cause; if a mechanism can catch it, that mechanism is the entry.

## Relationship to the plan

| Plan item | Ledger entry it closes |
|---|---|
| A0 | C-01 |
| P1 | C-02 |
| T0 | C-03 |
| C1 | C-04's recovery (not its recurrence) |
| N1, V1 | C-05 |
| T1 | none on its own: it is the diagnostic wording C-03 carries, so guidance arrives at the violation instead of in a comment |
