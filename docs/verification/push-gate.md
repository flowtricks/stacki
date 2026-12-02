# The push gate: twenty minutes to prove a one-line change

The pre-push hook runs the full gate; the gate's marker proves a **tree**, not a diff, so every commit
pays the whole run again. A tracker typo and a gate change cost the same. This plan makes the local
proof proportional to the change — without weakening the verdict or adding a step — and it records the
CI side that the same measurement exposes.

## 1. What is measured

Full gate, this host (16 cores, 15 GB, shared), `node dist/scripts/gate/runTests.js --jobs=8`, 2026-12-02:

| Phase | Time |
|---|---|
| Builds (clean, contracts, electron, web, scripts, morph, preload, runtime) | 34.3 s |
| Static checks | **5:58** (slowest: Studio verify 357.8 s; ESLint 253.4 s; tsc 10.3 s; prettier 19.5 s) |
| Suites (1,617; 8 at a time; 780 finished in ~7 min) | **~14.5 min** |
| Total | **~21 min** (killed at 780/1,617) |

The hook runs `npm test` with the default job count (16), where the suite phase is shorter but the
static peak — ESLint's 6 GB heap beside Studio verify — has been OOM-killed on this host. The 21 minutes
above is the conservative number.

The marker (`scripts/gate/gateMarker.ts`) is keyed by the working tree and the gate version. It cannot
be carried across commits, so `git push` after a one-line commit repeats everything. The A1/A2 work
measured `check:changed` (the edit loop); the push gate was out of scope. That is the gap this plan
closes.

CI baseline before F5/F2/F4/F6/F1: 26.1 min. The landed changes are expected to bring a PR to ~17 min,
with Windows Studio (16.7) and the Windows shard (16.5) as the new ceiling; the first PR run confirms it.

## 2. What must not change

- No new required step for a contributor, and no new blocking CI job.
- No silent skip: a failing suite still blocks the push and names itself.
- The full gate stays the CI verdict. A local proof may be **partial** only if the marker says so and
  the owner has accepted that trade (decision D6 below).
- Bounded resources: the total suite/Electron/static concurrency comes from the host, not from the
  number of shards.

## 3. Options

| # | Change | Saves | Cost | Risk | Acceptance |
|---|---|---|---|---|---|
| **P1** | Phase timings and a 20-second heartbeat (`[done/total] elapsed, ETA`) | 0 min; makes the wait legible | S | none | A long phase prints a line every 20 s; the report keeps each phase's duration |
| **P2** | Docs-only push fast path: if the diff from the proven tree touches only `docs/**` and root `*.md`, run the static checks and skip the suites | ~15 min on a docs commit | S/M | allowlist miss | A docs-only commit pushes in ≤ 7 min; any other path runs everything; marker records the base tree and the diff |
| **P3** | Overlap the static checks with the suites after the builds, with one total concurrency bound | ~5 min (21 → ~16) | M | CPU/memory contention | Same verdicts; peak RSS bounded; a slow static check does not delay a suite's start |
| **P4** | Local shard orchestrator: one build, 3–4 shard workers reusing `dist`, a combined marker | ~9–11 min (~21 → ~11) | M | cross-shard shared state (ports, fixtures, Electron) | Every suite in exactly one shard; a missing or duplicated shard writes no marker; a failing suite blocks and names itself |
| **P5** | Affected-suite selection (B1/B2): static checks + only the suites the diff can reach; unknown → full | push ~7 min; the real fix | L | a missed dependency lets a red tree reach a branch | The marker says `partial` with the graph hash; a known-good diff selects its suites in ≤ 90 s; an unknown file selects everything; CI remains full |

**P6 (landed, 2026-12-02):** a feature-branch push compiles the scripts and runs `check:local --types`
(the Desktop type-check targets, ~65 s here) instead of the gate; a push to
`main` and a version tag keep the full gate, the marker and the tag proof. This is the immediate
unblock: the pull request's CI runs the full gate on the exact commit, so the local machine no longer
repeats 1,617 suites to push a branch. P2 and P5 remain for a *local* full proof that is cheaper than
the old gate; they no longer stand between a change and its CI run.

P3 and P4 are pure speed; P2 and P5 change what the local proof **means**. P5 is the only option that
scales: twenty minutes is the price of 1,617 suites, and no amount of sharding removes the suite work.

## 4. The CI side

The same run that motivated this measured the PR side. F5/F2/F4/F6/F1 are in, so the next PR run should
show ~17 min. The remaining levers, in order:

1. **C2** (ready): upload each job's gate report and a summary. It is also the source for per-platform
   shard durations.
2. **Per-platform F1 plans** (F1's declared debt): the current plan is seeded from Linux durations; a
   suite slow only on Windows can still unbalance a Windows shard. Regenerate per OS from C2's reports.
3. **Windows Studio** (16.7 min): the ceiling after macOS leaves the PR matrix. Decide between splitting
   it into two jobs, or running it on `main` only (a D3 revisit) — a release-contract call, after the
   measured run.
4. **F0** (blocked): ~42 s of build per job, ~1 min of the Windows shard. Worth the audit only after the
   ceiling is known.

## 5. Sequence

1. **P1 and P6 are landed.** The push path is now the fast checks; the full gate is CI's job for a branch.
2. **Open the throwaway PR** and record the CI job times; confirm the F5/F2/F4/F6/F1 effect end to end.
3. **P2 and P5** for a cheap local full proof: P2 for docs commits, P5 for code. D6 is settled yes.
4. **C2**, then per-platform plans, then the Windows Studio decision (D7).

## 6. Decisions

| # | Question | Effect |
|---|---|---|
| **D6** | May the local pre-push marker certify a partial proof (docs-only or affected suites), with the marker saying so? | **Settled yes (2026-12-02).** P6 landed first: a branch push runs the fast checks and CI runs the full gate. P2/P5 make the local proof itself cheap. |
| **D7** | Is Windows Studio on every PR worth 16.7 min, or does it run on `main` only? | Removes the 16.7-min ceiling; loses Windows Studio per PR |
| **D8** | What is the target for a code push? | Sets the acceptance for P4/P5 (for example ≤ 10 min) |
