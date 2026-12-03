# Release workflow: changes that need the owner's approval

The release-gate change (full suite local, `check.yml` = static checks + Windows risk set; see
[release-speed.md](./release-speed.md)) is implemented without touching a protected file. These
follow-ups touch protected files (AGENTS.md "Enforcement"), so they are written here as exact
diffs and **not applied**. None of them is required for the new flow to work; each closes a gap or
keeps a document true.

| # | File | Why | Risk if not applied |
|---|---|---|---|
| 1 | `scripts/policy/pushChecks.mts` | A hand-pushed tag on a green `check.yml` skips the local full gate; `check.yml` no longer runs the full suite | A tag pushed by hand (against the runbook) could release code that never passed the full suite; `release:ship` itself refuses that |
| 2 | `AGENTS.md` | "CI runs the same checks" is no longer true for the suites | The rule text says more than CI does |
| 3 | `docs/enforcement.md` | Rows 17, 18, 20 and 21 describe the old CI and candidate | The enforcement map is wrong |
| 4 | `CLAUDE.md` | "CI runs it on every pull request" | Agents believe CI runs the full gate |
| 5 | `scripts/eslintPlugin/` (optional) | Move `windowsRiskScan.mts`'s four rules into ESLint so editors show them | None: the scan runs in `check.yml` and `release:preflight` |

## 1. `scripts/policy/pushChecks.mts`: a tag needs a marker, not a green Check

```diff
@@ header comment
-// The full gate is skipped only when it would repeat a verdict already reached
-// for the same inputs (decidePushGate): every pushed commit's tree passed the
-// full gate here (gateMarker.ts), or a tag names a commit origin/main already
-// holds and check.yml passed on every platform. The static checks still run.
+// The full gate is skipped only when it would repeat a verdict already reached
+// for the same inputs (decidePushGate): every pushed commit's tree passed the
+// full gate here (gateMarker.ts). Since 1.4.25 check.yml is the release gate
+// (static checks and the Windows risk set), not the full suite, so a green
+// Check no longer proves a tag. The static checks still run.
@@ export function decidePushGate(pushedRefs: string, evidence: PushEvidence): PushGateDecision {
     const marker = evidence.marker(ref.localObject);
     if (marker !== undefined) {
       reasons.push(`${ref.remoteRef}: ${marker}`);
       continue;
     }
-    if (ref.remoteRef.startsWith('refs/tags/')) {
-      const proven = evidence.taggedOnGreenMain(ref.localObject);
-      if (proven !== undefined) {
-        reasons.push(`${ref.remoteRef}: ${proven}`);
-        continue;
-      }
-    }
     return { kind: 'full', reason: `${ref.remoteRef} (${ref.localObject.slice(0, 12)}) has no passed gate for its tree` };
```

Then remove `taggedOnGreenMain` from `PushEvidence`, `NO_PUSH_EVIDENCE` and `systemPushEvidence`
(and the now-unused imports `exactCheckProblem`, `readExactCheckRun`, `flowtricksEnvironment`), and
change the test of the tag shortcut in `test/scripts/policy/` to expect `full` for a tag without a
marker. `release:ship` creates tags through the API, so it is unaffected.

## 2. `AGENTS.md`, section "Enforcement"

```diff
-- Git hooks check staged files, commit messages, and pushes. Never skip them
-  (`--no-verify`); the agent hooks refuse it, and CI runs the same checks.
-- Pushes run the full clean-build and regression gate locally so passing
-  TypeScript alone cannot send a known test failure to GitHub.
+- Git hooks check staged files, commit messages, and pushes. Never skip them
+  (`--no-verify`); the agent hooks refuse it, and CI runs the same static checks.
+- Pushes run the full clean-build and regression gate locally; it is the only
+  place the full suite blocks anything. CI runs the static checks and the
+  Windows risk set on every push, and the full suite nightly (`suite.yml`).
+  `npm run release:ship` refuses to bump or tag code whose tree has no local
+  gate marker (`npm run release:preflight` makes one).
```

## 3. `docs/enforcement.md`

```diff
-| `pre-push` | `git push` | Full CI gate: clean builds, Desktop and Studio static checks and tests; a pushed version tag (`refs/tags/v<digit>…`) then runs the Linux preflight. Skipped only when every pushed tree already passed the full gate here (a marker keyed by tree hash and gate version, `scripts/gate/gateMarker.ts`) or a tag names a commit on `origin/main` that `Check` passed; `npm run check:local` (and the static Linux preflight for a tag) still runs | As above |
-| Release (`npm run release:ship`) | Every release | The bump is a GitHub commit made from origin's files (version lines only, read back; subject fixed at 37 characters), so no local hook runs on it; the tag is created only when `Check` and `Candidate` are green on that exact SHA (`promote.mts` proves it again before publishing). The pre-push gate's job moves to CI on the exact commit | None: `release.yml` refuses to publish without both proofs |
+| `pre-push` | `git push` | The full gate: clean builds, Desktop and Studio static checks and every suite; a pushed version tag (`refs/tags/v<digit>…`) then runs the Linux preflight. Skipped only when every pushed tree already passed the full gate here (a marker keyed by tree hash and gate version, `scripts/gate/gateMarker.ts`); `npm run check:local` (and the static Linux preflight for a tag) still runs. Since 1.4.25 this is where the full suite blocks | As above |
+| Release (`npm run release:preflight`, `npm run release:ship`) | Every release | Preflight runs the Windows risk scan and the full gate on a clean checkout of `origin/main` (or finds its marker). Ship bumps and tags only when that tree (or a version-only bump's parent) has a local gate marker (`scripts/release/localGate.mts`), and `Check` and `Candidate` are green on the exact SHA (`promote.mts` proves those two again before publishing) | None: `release.yml` refuses to publish without both proofs |
-| CI (`npm test -- --shard=k/4`) | Every pull request and push to `main` | Builds, `tsc` (app and scripts), ESLint, Prettier, scan, every test: a desktop static-checks job (`npm test -- --checks=desktop`), a Studio verify job (`--checks=studio`, 25-minute limit) and four test shards per platform, together exactly `npm test` (`scripts/gate/testShard.ts`); `test (<os>)` passes only when all six did | **No**, once `main` requires the `Check` workflow |
-| Nightly tier (`npm test -- --tier=nightly`) | Every night (`nightly.yml`, all three platforms; a red night opens or comments on one issue) and every release candidate (`candidate.yml`, whose final job needs it) | The endurance suites marked `tier: 'nightly'` in `scripts/gate/testSuites.ts`, which `npm test`, the shards and pre-push leave out; `test/scripts/gate/testTiers.test.ts` proves every suite is in exactly one tier and both workflows run this one | No: a release cannot be promoted past a red one |
+| CI release gate (`check.yml`) | Every pull request and push to `main` | Format, policy scan, Windows risk scan (`scripts/release/windowsRiskScan.mts`), both type-check programs, the desktop static checks with builds (`npm test -- --checks=desktop`), and the Windows risk set (`scripts/release/windowsRiskSuites.mts`, the suites that failed on Windows only in 1.4.24) | **No**, once `main` requires the `Check` workflow |
+| Candidate (`candidate.yml`) | Every push to `main` while its version is unreleased | Build, sign, notarize; start the packaged app on macOS and Windows (`scripts/release/packagedSmoke.ts`) and the installed Linux packages (`linuxSmoke.ts`); check the update feeds | No: the tag needs it green on the exact SHA |
+| Full suite (`suite.yml`, `npm test -- --shard=k/4`) | Every night and on demand | Exactly `npm test` on all three platforms (`scripts/gate/testShard.ts`); a red night opens or comments on one issue. Does not block a release | Not a gate |
+| Nightly tier (`npm test -- --tier=nightly`) | Every night (`nightly.yml`, all three platforms; a red night opens or comments on one issue) | The endurance suites marked `tier: 'nightly'` in `scripts/gate/testSuites.ts`, which `npm test`, the shards and pre-push leave out; `test/scripts/gate/testTiers.test.ts` proves every suite is in exactly one tier | Not a gate since 1.4.25 |
```

## 4. `CLAUDE.md`

```diff
-- The full gate is `env -u ELECTRON_RUN_AS_NODE npm test`; CI runs it on every pull request.
+- The full gate is `env -u ELECTRON_RUN_AS_NODE npm test`; the pre-push hook runs it, CI runs it
+  nightly (`suite.yml`). CI on every pull request runs the static checks and the Windows risk set.
+- Releasing a version: `npm run release:preflight`, then `npm run release:ship -- --confirm`.
```

(and drop the old "Releasing a version" line, which this replaces).

## 5. Optional: the scan's rules in ESLint

`scripts/release/windowsRiskScan.mts` holds four text rules with a per-file ratchet
(`windowsRiskBaseline.json`). As ESLint rules in `scripts/eslintPlugin/` they would show in the
editor and use the AST instead of text. Not needed for the gate; propose only if the text rules
prove noisy.
