# DX decisions: the five calls the plan needs

**Status: proposal for approval.** `dx-review.md` holds the evidence, `dx-plan.md` holds the order, and this page holds the five decisions the plan cannot make for itself. Each one compares real alternatives against criteria that matter here, gives a recommendation, and states what would reverse it.

**How to read a confidence label:** `high` — the evidence decides it, and a reversal needs new facts; `medium` — the evidence favours one option, and a measurement listed in §8 could flip it; `low` — judgment, and it should be revisited rather than defended.

## 1. Summary

| # | Decision | Recommendation | Confidence | Cost |
|---|---|---|---|---|
| — | Required `CODEOWNERS` review | **No** | high | 0 |
| — | Blocking test-integrity and a required `Check-change:` trailer | **No** | high | 0 |
| — | `Verified:` stamps | **No** | high | 0 |
| — | Feature map | **Yes as the verify driver's index; no as a folder-coverage test** | high | S |
| — | Ambient timers | **Freeze and allowlist; no `Scheduler` port** | high | S vs L |
| D1 | What the tool-call guard refuses, and what it asks | Snapshot the guarded files, **ask** on any out-of-band change, deny nothing | high | S |
| D2 | Approval grants: scope, or grants at all | **Not yet.** Batch the prompt per tool call and show the guarded diff; intent grants only if policy-heavy weeks repeat | medium | S vs M |
| D3 | Which platforms run Studio's verify | **Drop macOS.** Keep Linux and Windows | high | S |
| D4 | Which platforms run Desktop's suites per PR | **Linux + Windows on PR; macOS on `main` and nightly**, after F1 balances the remaining shards | medium | M |
| D5 | Who fixes the p99 > 40 s suites, and who reads a red nightly | One bounded issue queue for both: at most five a week, area-assigned, closed under budget | high | S |

The rows marked `—` came out of investigating the lean plan's claims and the talk behind it (`dx-review.md` §2 and §3); the D-rows are the calls the plan needs. Each is compared below.

## 2. Evidence that bears on all of them

Measured on this tree today, or read from the files named. These are the facts the comparisons use; anything not in this table is judgment and is labelled as such.

| Fact | Value | Source |
|---|---|---|
| Files behind the per-edit `ask` | 51 | `scripts/agent/core.mts` |
| Non-merge commits in the last 300 that touched a guarded file | **2 (1%)**, median **5** files each | `git log --name-only` |
| Commits in the last 400 whose subject says revert/sweep/restore/undo | 7 | `git log --format=%s` |
| Suites in the gate | 1,590 (127 start Electron, 11 run `alone`) | discovery |
| Shard spread by path hash | 386 / 415 / 419 / 419 suites; `alone` 1 / 3 / 5 / 2 | `testShard.ts` |
| Studio suites `verifyStudio` runs | 216 `*.test.ts`; **18** assert platform or CRLF behaviour | `studioChecks.mts` |
| Studio browser suites it does **not** run | 90 `*.browser.ts` (they pick Chrome's path by platform) | `studio/test/` |
| Desktop test files that branch on platform | 131, concentrated in `electron/**` (58) and `renderer/ai` (21) | `grep` |
| Desktop source files that branch on platform | 33, in `electron/` (12 handlers, 9 project, 6 lib) | `grep` |
| Recorded platform-specific failures | Windows: a real product race (`test-timing-audit` 2/4), EBUSY rmdir (`knownFlakes`). macOS: tooltip Escape timing only (`knownFlakes`) | docs |
| A clean build | 33 s here; 112 MB of output | measured |

Three of these change the shape of the answers:

1. **Guarded edits are rare and broad.** 1% of commits, five files at a time. So the prompt is not a daily tax — it is a burst during policy work. That moves D2 from "make it once" to "make the burst cheap", and it lowers A4's priority relative to where the plan first put it.
2. **Every recorded platform-specific *product* failure is on Windows; macOS's recorded failures are timing and focus.** That is what separates D3 and D4 from a blanket "Linux only".
3. **Studio's verify runs no browser suite.** Its platform-sensitive work is CRLF and path handling in 18 suites. macOS is the slowest (600 s measured) and the least informative for it.

### Three decisions the evidence settles

These were open in the first draft and are not any more. Each one is a control the lean plan removed for a stated reason; the investigation supplies either a stronger reason or a correction to the evidence.

| Decision | Outcome | Evidence |
|---|---|---|
| Required `CODEOWNERS` review | **No** | `.github/CODEOWNERS` names one owner, and GitHub does not let an author approve their own pull request, so a solo maintainer's pull requests could never merge without a second reviewer or a bypass list. The maintainer's reason ("adds approvals") is the weaker one. |
| Blocking test-integrity and a required `Check-change:` trailer | **No** | `docs/regression-audit.md` maps all 86 removed test titles to commits that changed the contract on purpose, and 1% of commits touch a guarded file. There is no evidence of silent weakening to catch — the audit's real finding was 13 sweeping commits, which is a different defect and is addressed by A0. |
| `Verified:` stamps | **No** | Agreed with the maintainer: the report (C1) holds what they would index. |
| Feature map | **Yes as the verify driver's index; no as a folder-coverage test** | `npm run verify -- --feature=<id>` (kept by the lean plan) cannot take an id without a registry, and "the thing in the left sidebar" is not a specification. The talk's map is of behaviour — how a person reaches it and what proves it — not of files, so the policy test over `src/features/*` stays rejected while five journey entries arrive with V1. |
| Ambient timers | **Freeze and allowlist; no `Scheduler` port** | 565 ambient timers (361 `src/`, 183 `electron/`, 21 `shared/`), 40 of them with a comment directly above explaining why that one is justified. The test-timing allowlist shows the shape that works: a count that may only fall, an expiry the scanner enforces, and a window it caps. Converting 565 sites is a large refactor with no measured payoff yet; stopping the copies costs one lint and a list. |

## 3. D1 — what the tool-call guard does

**The question.** The guard currently asks when a command *names* a guarded file, so a whole-tree operation passes (`dx-review.md`, M6). How should it decide?

| Option | Covers the sweep class | False-positive cost | Bypass difficulty | Code | Who pays when it fires |
|---|---|---|---|---|---|
| **A.** Extend the command deny-list (`git checkout … -- .`, `rm -r`, `mv`) | Partially: the next spelling walks past | Low | Easy — a shell is Turing-complete | S | Nobody, until a real sweep uses a new spelling |
| **B.** Snapshot the guarded files; **ask** on any out-of-band change | **Yes**, whatever the command | Low: guarded edits are 1% of commits, and a legitimately rewritten guarded file is rare | Hard: the outcome is what is checked | S | The human, once, with the files named |
| **C.** Snapshot; **deny** outright | Yes | Medium: a legitimate merge or rebase touching a guarded file becomes a dead end on Codex | Hard | S | The agent, which must then ask anyway |
| **D.** Leave the hook; gate at the commit boundary only (`Check-change:` + CODEOWNERS) | **No** during the session; yes at the commit | None | None until commit; the work is already lost | M | The reviewer, later |
| **E.** Make the guarded files read-only during a session | Yes | High: breaks formatting, merges, dependency updates | Hard | M, platform-specific | Everyone, always |

**Recommendation: B, and only B.** Three reasons.

- **The ask already blocks execution.** Nothing runs until the human answers, so a separate `deny` list buys nothing that the ask does not, while adding a second failure mode: on Codex an ask becomes a refusal, and a legitimate `git merge` that touches `AGENTS.md` would dead-end the agent. C is a strict loss against B.
- **A is the option that produced this hole.** The file itself says the shell check is a heuristic; extending a heuristic list is how `git checkout -- .` came to be allowed.
- **D delays detection to the point where the content is already gone, and E breaks legitimate work.** Both are worth noting as the durable ends of the spectrum, and neither is worth its cost today. D's real component — `Check-change:` — is already D3 in the plan and should land regardless.

**What counts as "out of band":** a guarded file changed in a tool call that did not declare it. Edit tools declare their path, so they are unaffected. A shell command declares nothing, so any guarded change it causes asks. `git stash`, `git stash pop` and `npm run format` therefore ask when they touch a guarded file — and that is correct: stash is the first half of the checkout-`.`, and a formatter rewriting a guarded file is a real change to a gate.

**Reversal condition:** more than one unexplained prompt in a week of normal work. The measurement is already in the plan (wave 0 observes for two days before enforcing).

**Cost:** S. 0.72 ms to read all 51 files; under 10 ms for `git status`.

## 4. D2 — approval grants: what scope, or whether

**The question.** A5-style grants could remove the burst: five files, five prompts. But the evidence says the burst happens about twice per 300 commits, and every option spends something.

| Option | Prompts per 5-file policy task | Blast radius of one answer | Record it leaves | Code |
|---|---|---|---|---|
| **A.** File-list grant, 4 h | **5** — the agent cannot know the set before it starts, so it asks file by file and the grant matches today | One file each | A path list | M |
| **B.** Folder or prefix grant, 4 h | 2–3 | **Largest**: `scripts/policy/` is the scanner itself; one answer allows any weakening under it | A prefix | M |
| **C.** Intent grant: the human approves one line ("add a lint rule for X"), 8 h | **1** | The whole task, bounded by the human's own words | A sentence, which review can read later | M |
| **D.** No grant: batch the prompt to one per tool call and show the guarded files' diff stat | **5**, each one keystroke with the diff in front of it | One file each | The prompt log | **S** |
| **E.** Status quo | 5, blind | One file each | None | 0 |

**Recommendation: D now; C only if a policy-heavy week happens twice.** A is the trap: it costs a day and leaves the prompt count where it is, because the agent cannot declare a file set it has not discovered yet. B is the option to refuse on principle — it makes the highest-consequence directory answerable with one click. C is the only option that gets to one prompt, and it is honest as an *index* rather than as a *control*: the hook cannot check that an edit serves the approval, so what makes C safe is D1 (the diff-level integrity check), not the grant.

D is worth stating plainly because it is a fifth of the work: a prompt that shows `eslint.config.mjs +48 −3` and the three other guarded files is a decision a person can make; the same prompt five times, saying only the path, is the one being complained about. If the complaint is *keystrokes*, D fixes it for a day's work. If it is *interruption*, only C does.

**Consequence for the plan:** A4 leaves wave 5. D enters wave 1 (it is a prompt change next to A3 and needs no integrity check to be safe), and C waits in wave 7 behind two observations of a policy-heavy week. Wave 5 keeps D1 and D2-the-GitHub-setting, which are the parts that make weakening visible.

**Reversal condition:** two weeks where policy work is a regular task and the batched prompt still costs more than it explains.

## 5. D3 — which platforms run Studio's verify

**The question.** `assessShards` requires `test studio (<os>)` on all three platforms. Each is one job, and the macOS one measured **600 s**.

| Option | Platform coverage | Jobs removed from a PR | What it would miss |
|---|---|---|---|
| **A.** All three (status quo) | Complete | 0 | Nothing, at 3× a 10-minute job |
| **B.** Linux only | CRLF and path handling on Windows untested | 2 | A Windows-only regression in 18 suites — the one platform with a recorded product failure |
| **C.** Linux on PR; Linux + Windows on `main` and nightly | Windows checked before any release, not per PR | 1 (macOS) | Nothing, only latency |
| **D.** Linux + Windows everywhere; drop macOS entirely | Everything that asserts platform behaviour | 1 (macOS) | Nothing measurable: the macOS branch in Studio's tests selects a Chrome path in `.browser.ts`, which this job does not run |

**Recommendation: D.** It needs no event-dependent logic, it removes the slowest and least informative job, and it keeps the platform where a real defect was recorded. C is the better answer if Windows minutes matter; it is strictly more complex for one job's worth of minutes, so start with D and revisit if the Windows job is slow.

**Decision (2026-12-02): D.** Studio's verify runs on Linux and Windows; the macOS matrix entry is gone. Implemented in `check.yml`, `STUDIO_OPERATING_SYSTEMS` and `studioJobsFor`.

The evidence for D over B is narrow and worth stating: 18 of 216 suites assert CRLF or `win32` behaviour, and `cmsConnections.test.ts` skips a case on Windows — so Windows coverage carries information Linux cannot. No Studio suite asserts macOS behaviour outside the Chrome path that this job never executes.

**Reversal condition:** a Studio defect found on macOS after D lands, or a `studio/test/*.test.ts` that asserts macOS behaviour.

**Cost:** S — delete one matrix entry, update `STATIC_CHECK_OPERATING_SYSTEMS`/`studioJobName` usage in `releaseStatus.mts` and `checkShards.mts`. **Release contract:** it changes which jobs a platform must have.

## 6. D4 — which platforms run Desktop's suites on a PR

**The question.** Today every PR runs four shards on three platforms. 12 of 20 jobs.

| Option | Coverage | PR jobs removed | What it would miss |
|---|---|---|---|
| **A.** Three platforms (status quo) | Complete | 0 | Nothing |
| **B.** Linux on PR; three on `main` and nightly | Platform behaviour per PR | 8 (Windows + macOS shards) | A Windows `electron/project` regression until merge — 58 platform-branching desktop suites |
| **C.** Linux + Windows on PR; macOS on `main` and nightly | The platform with a recorded product defect stays | 4 | A macOS-only regression until merge; its recorded failures are timing and focus |
| **D.** Three platforms on PR with 2 shards on macOS and Windows | Complete | 0 jobs, half the per-job work | Nothing — but the shard holding the soaks still sets the wall clock until F1 |

**Recommendation: C, and only after F1.** The order matters: dropping the macOS shards makes the remaining platforms the critical path, and with a hash-balanced shard set the Windows shard can inherit the soaks and stay slow. F1 first, then C.

**Decision (2026-12-02): C, after F1** (F1 landed the same day). A pull request runs Linux and Windows shards; the matrix leaves macOS out and `test (macos-latest)` says why; a push to main still runs all three. Implemented with the shard job's event condition and `checkShards --event`; the nightly half waits for N1.

B is the cheapest and the option to refuse: 131 desktop test files branch on platform, 33 source files branch, and the only recorded platform-specific product failure is on Windows. Proving one platform per PR would replace a real check with a guess.

D is the conservative fallback if the owner will not move macOS off PRs: it keeps complete coverage and halves the per-shard work. It is worth noting that D plus F1 may get most of C's benefit with none of the coverage loss.

**Reversal condition:** a macOS-only defect reaching `main`, or Windows shards becoming slow enough that C's four jobs are the new bottleneck.

**Cost:** M. `assessShards` keys on `CHECK_OPERATING_SYSTEMS` per event; `.github/workflows/check.yml` gains an event condition; `releaseStatus.mts` must keep requiring all three on `main` for the tag proof. **Release contract.**

## 7. D5 — who fixes the p99 > 40 s suites, and who reads a red nightly

**The question.** Two unowned queues: the tail (about a hundred suites, p99 43 s against a median of 0.64 s, which decides which shard is last) and the nightly run the lean plan wants to add. Both fail the same way — a report nobody reads.

| Option | Forcing function | Cost | Failure mode |
|---|---|---|---|
| **A.** The gate owner owns both | A name in a doc | S | No cadence; it competes with feature work forever |
| **B.** Area owners own their slow suites and their nightly failures | None | S | Silent drift; nobody notices a suite crossing 40 s |
| **C.** One bounded queue files ≤ 5 issues a week from the gate report and the nightly, area-labelled, closed when green twice | The issue exists and is assigned | S | Issue noise if the bound is not enforced |
| **D.** Defer with a calendar reminder | None | 0 | The same, later |

**Recommendation: C, one queue for both signals, bounded at five issues a week and deduplicated by suite.** The ingredients already exist or arrive with C1: per-suite durations, and a nightly that can open an issue. Two rules keep it quiet: never file more than five in a week (the tail is ranked, not swept), and close automatically after two consecutive green runs, so the ledger only shrinks. B is C without the forcing function; A is C without a cadence.

**Why one queue and not two.** The nightly's red run is exactly the signal the tail audit needs (the soaks are the p99 suites), and two queues would compete for the same attention. The lean plan says "a red run opens an issue"; this is the owner that sentence is missing.

**Reversal condition:** the queue grows past the bound for two weeks, which means the tail is a design problem, not a queue (F1's shard balance plus a decision about whether those suites belong on pull requests at all).

## 8. What would flip each of these

| Decision | Measurement | Where it comes from |
|---|---|---|
| D1 | unexplained prompts per week of normal work | wave 0's two-day observation |
| D2 | how often a task is policy work, and whether the interruption or the keystrokes are the complaint | two weeks of session logs |
| D3 | Studio's Windows job duration | one CI run |
| D4 | per-shard durations per platform after F1 | CI job timings |
| D5 | the number of suites over budget, ranked | C1's report |

## 9. What this changes in the plan

| Item | Before | After |
|---|---|---|
| The unit of progress | waves completed | **a `corrections.md` entry closed**: the class stops recurring and its copies are gone |
| T0 | ambient timers deferred as "no clear payoff" | **freeze new ones in `src/features/**` and `src/app/**`**, seed the allowlist from 565 sites; the port stays declined |
| M1 | feature map declined outright | **restored as the verify driver's index** (five journeys, behaviour-level, no folder test) |
| Q1 | loop latency only | **revert rate and one named user-visible behaviour**, printed beside the volume |
| A0 | ask, deny `reset --hard` and `read-tree` | **ask only**; the ask already blocks, and a deny dead-ends legitimate merges on Codex |
| A4 | one scoped grant in wave 5 | **split**: the batched prompt that shows the diff moves to wave 1 as D2-D; intent grants are not in the plan at all until a policy-heavy week repeats |
| A5 | "the allowlist becomes a ratchet" | **two holes closed in a ratchet that already exists** — expiry is enforced and capped at 190 days; what is missing is that a new entry can be added freely and a below-count is only reported |
| C3, C4, D1, D2-the-review-setting, D3-enforce, E2, E3 | waves 3–7 | **declined** (`dx-plan.md` §6); the maintainer's reasons hold, and two of them turned out to be stronger than the ones given |
| P1, N1, V1 | absent from this plan | **adopted from the lean plan** — the clean-checkout preflight, the non-blocking nightly and `npm run verify` all cost the pull-request loop nothing |
| F5 | Studio's verify on Linux only | **drop macOS, keep Windows**; one matrix entry, no event logic |
| F2 | three platforms on PR → affected set on PR | **Linux + Windows on PR, macOS on `main` and nightly**, after F1 |
| D5 | an open ownership question | one bounded issue queue for the p99 tail and the nightly's red runs |

The ordering survives: A0 is still first (it is what makes the lean plan's central premise true), waves 1–4 only remove time, and the two release-contract changes sit last and need a written decision — this page is that decision's input, not the decision.
