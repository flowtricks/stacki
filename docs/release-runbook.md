# Release runbook

```sh
npm run release:preflight            # on a clean, up-to-date main: the full gate here (or its marker) and the Windows risk scan
npm run release:ship                 # where the release stands, and the next step; writes nothing
npm run release:ship -- --confirm    # every next step until live, or a stop with the reason
```

That is the whole process. `release:ship` reads and writes GitHub only, plus this clone's local
gate markers. Stop it any time (Ctrl-C) and run it again; it resumes where the release is.
Why it is built this way, with measurements: [release-speed.md](./release-speed.md).
History: [releases.md](./releases.md). npm detail: [create-stacki.md](./create-stacki.md).

## 1. What blocks a release

| Where | What | Time |
|---|---|---|
| This machine | The full gate (`npm test`), from the pre-push hook or `release:preflight`; `release:ship` refuses a commit whose tree has no marker | about 7 min, 0 if the push already ran it |
| `Check` on the exact SHA | Format, policy scan, Windows risk scan, type checks, desktop static checks; the Windows risk set (11 suites that failed on Windows only in 1.4.24) | 8 to 10 min |
| `Candidate` on the exact SHA | Build, sign, notarize; start the real app on macOS, Windows (installed) and Linux (deb, AppImage) | 15 to 20 min (the macOS build) |

The full suite on three platforms (`Full suite`, `suite.yml`) and the nightly tier run every night
and on demand (Actions > Full suite > Run workflow). They never block a release. A red Full suite run is triaged after it
completes (`suite-triage.yml`, `scripts/release/suiteTriage.mts`): its failed jobs are
rerun once, whatever failed, and the two attempts are compared per platform and suite.

| On the two attempts | It is | Where you see it |
|---|---|---|
| Failed on both | Real | The one issue, opened or commented on, with its first error line |
| Failed on one, no result on the other (lost job, unreadable log) | Unconfirmed, treated as real | The same issue, in its own section |
| Failed on one, passed on the other | Flaky | The `Full suite triage` run's summary and log; listed in the issue only beside a real failure |
| Runner lost on both | Infrastructure | A comment if the issue is already open; never opens it |

Fix a real or unconfirmed one on `main` like any bug.

## 2. What it does

| Step | When | What | Time |
|---|---|---|---|
| preflight | before you start | Fetch, refuse unless HEAD is `origin/main` and clean, Windows risk scan, full gate (skipped if the push already proved this tree); warns, never blocks, when npm has a newer major than the tested list (`scripts/release/testedMajors.mts`, [tested versions](tested-versions.md)), or when the AI panel's adapters or minimum CLI versions trail the latest models (`scripts/release/agentPins.mts`) | 0 to 7 min |
| bump | the version on `main` is public, Check green on it, local gate proven | A GitHub commit `chore(release): version X.Y.Z` (next patch) on top of `origin/main`, fast-forward only | 1 min |
| wait | Check or Candidate running | One line a minute; at minute 5 a forecast | 15 to 20 min |
| rerun | a job failed with a known infrastructure signature, first attempt | `gh run rerun --failed`, once | |
| tag | Check **and** Candidate green on the exact SHA, local gate proven | Creates `vX.Y.Z` on that SHA | seconds |
| promote | tag exists | release.yml proves the candidate, downloads its artifacts, checks them, uploads, publishes | 1 to 2 min |
| post | public | Release post: npm `create-stacki`, the site, verify | about 20 min (users already have the app) |

Candidate builds start by themselves on every push to `main` while its version is unreleased, so
bumping early makes the release moment short: **green Candidate to live in about 3 minutes; bump to
live in about 20.**

## 3. When it stops

Every stop on a red Check or Candidate prints **one digest of every failed job and suite with its
first error line**. Fix all of them in one commit; one round, not one per failure. The same digest
for any run: `node --experimental-strip-types scripts/release/runDigest.mts --run=<id>`.

| It says | Do |
|---|---|
| `nothing is bumped: the full gate has not passed on ...` or `not tagged: ...` | `npm run release:preflight` on an up-to-date clone of `main`, then run the command again. |
| `STOPPED: Check: ...` with `test windows risk` | A Windows-only failure. Give an agent the digest; it fixes all of it on `main` with a regression test. The version stays; run the command again. |
| `STOPPED: Check: ...` with `policy` or `test static` | Format, lint, types or the policy or Windows risk scan; the digest names the file. |
| `STOPPED: Candidate: ...` | The app did not build, sign, notarize or start. Real failure; same as above. |
| `forecast: AT RISK, n job(s) still waiting for a GitHub runner` | Nothing; GitHub capacity. It keeps waiting; an unacquired job is rerun once. |
| `promoting vX.Y.Z failed twice` | Open the run; nothing was rebuilt, so it is an upload or a token. Fix, then `gh run rerun <id> --failed --repo flowtricks/stacki`. Never move the tag. |
| `release.yml did not start within 3 minutes of the tag` | Check Actions for a Release run on the tag; run the command again. |
| `main could not be fast-forwarded` | Someone pushed meanwhile; run again. |
| `Release post ended failure` | Desktop is live. The post summary names the stage (npm, site, verify) and its one step (section 5). |

## 4. Before merging many branches

The 1.4.24 release merged 394 commits from 8 branches straight into `main`; the first CI run on
them was on `main`. Instead:

1. Merge them on one integration branch and open a pull request: `Check` (including the Windows
   risk set) runs on it.
2. Optionally run Actions > **Full suite** and Actions > **Candidate** (rehearsal) on that branch.
3. Read every failure with `runDigest.mts`, fix them in one commit, push once.
4. Fast-forward `main` when `Check` is green; the pre-push hook runs the full gate on the result.

## 5. Rehearse (nothing reaches users)

- Actions > **Candidate** > Run workflow, rehearsal ticked (the default): builds, signs, notarizes
  and smoke-tests any branch or commit. Its title says "(rehearsal)"; it is never promoted.
- Actions > **Release** > Run workflow with `tag` = the version that commit carries and `sha` = the
  commit: a dry run. It proves Check and the candidate, downloads and checks every file, and stops
  before any upload. Release post ignores it.

## 6. Rules

- **Patch versions only** (1.4.7 -> 1.4.8). A minor or major needs the maintainer.
- **Never** move, delete or recreate a tag; never force-push; never `--no-verify`.
- The tag exists only after Check and Candidate are green on its commit and the local gate passed on
  its code, so a test can no longer burn a version. A burned old-process tag is skipped, never reused.
- **Known flakes** (`scripts/release/knownFlakes.mts`): one rerun, first attempt only. Add one only
  with its regression row in `test/scripts/release/rerunPolicy.test.ts`.
- **Windows risk set** (`scripts/release/windowsRiskSuites.mts`): add a suite only when it failed on
  Windows only for a Windows-only class, with its run; timing probes stay out. Keep it under 4
  minutes of suite time (the test holds the budget).
- **Cross-platform rules**, held by `windowsRiskScan.mts` where a text scan can: a temp folder by its
  long path (`longTemporaryFolder`, never `fs.realpathSync(os.tmpdir())`); `--import` takes a file URL
  (`preloadImportFlag`); `capturePageRetrying`, never a raw `capturePage`; no bare `npm`/`npx` spawn
  without a shell; `removeFolder` for a folder a process ran in. Also: `path.join` and both separators in assertions; delete
  `ELECTRON_RUN_AS_NODE`, never set it to `''`; bounded retries on `EBUSY`/`EPERM`/`ENOTEMPTY`; wait for
  observable state with `pollUntil`/`waitFor` (`test/helpers/waitFor.js`), never a fixed sleep; no
  fonts, locale or timezone; pointer probes are macOS-only; no token-shaped literals.
- Credentials: nobody pastes tokens into chat or code; `gh` must be signed in as `flowtricks`.
- Release post failures: npm E404 is the trusted publisher (npmjs.com > create-stacki > Settings >
  Trusted Publisher: `flowtricks` / `stacki` / `publish-create-stacki.yml`), then Actions > Release
  post > Run workflow with the Release run id. npm lag after 30 minutes: run Release post again
  later, never republish. A failed site deploy leaves the old site up.
- An agent running a release must not sit on a permission prompt: `release:ship -- --confirm` needs
  only `gh` (as `flowtricks`) and `git`; start it where those are already allowed.

## 7. Manual fallback (only if the scripts are broken)

From a fresh clone, as `flowtricks`, with the full gate passed on the commit (preflight), and
Check and Candidate green on it:

```sh
node --experimental-strip-types scripts/release/promote.mts --sha=<sha> --tag=vX.Y.Z --dry-run=true   # the proof
gh api --method POST repos/flowtricks/stacki/git/refs -f ref=refs/tags/vX.Y.Z -f sha=<sha>
node --experimental-strip-types scripts/release/verifyRelease.mts X.Y.Z --wait-minutes=15
```

The old local path (`releaseGo.mts`, `prepare.mts`) still works and still runs the pre-push gate.
