# Evidence: reports, stamps, and artifacts

**Status: proposal.** No report schema is implemented yet. This document defines what evidence is, how it is written, how it is attached to a commit, and what it must never contain.

## 1. Why evidence

A green check that says only “passed” answers one question: the command exited zero. It does not answer:

- which user journey was exercised;
- what the person did, step by step;
- what state was observed and what state was expected;
- whether a failure path was tried;
- where the screenshot or log is.

The gate already captures the output of a failing suite. That is enough for a unit test, not for a visual editor whose worst bugs are “the panel flickered”, “the file was rewritten”, or “the dialog closed itself.” Evidence is the difference between a red check an agent can act on and a red check that starts a rerun.

## 2. Kinds of evidence

| Evidence | Written by | Used for |
|---|---|---|
| `report.json` | `npm run verify` | The per-step record: action, expected, observed, status, artifact names. |
| Screenshots | `npm run verify` | Diagnosis of a visual failure; not a pixel-diff oracle. |
| Console and network log | `npm run verify` | Unexpected errors, failed requests, unhandled rejections. |
| File diff | `npm run verify` | What the app wrote to the disposable project, and what it left unchanged. |
| Gate report | `npm test -- --report=…` | Which suites ran, which failed, how long they took, how to reproduce. |
| `Verified:` stamp | Commit message | A human- and machine-readable index of what ran for this commit. |
| CI artifact | Workflow upload | The report and screenshots retained outside the runner. |

A screenshot alone is not evidence of correctness. The report's step and outcome is the assertion; the screenshot is how a person sees what happened.

## 3. Verify report schema

The runner writes `node_modules/.stacki-verify/<feature>/report.json` (or `--out=<directory>`). The schema is versioned and parsed before anything reads it; a malformed report is a harness error, not a pass.

```json
{
  "schema": "stacki-verify/1",
  "feature": "style/panel-edit",
  "featureTitle": "Edit an element's style on the canvas",
  "status": "failed",
  "commit": "cac48d00",
  "tree": "8c1b…",
  "startedAt": "2026-11-30T10:00:00.000Z",
  "finishedAt": "2026-11-30T10:02:14.000Z",
  "environment": {
    "platform": "darwin",
    "arch": "arm64",
    "node": "v22.18.0",
    "electron": "44.0.0",
    "fixture": "style-soak",
    "fixtureVersion": "1",
    "seed": 1234,
    "throttle": 1
  },
  "steps": [
    {
      "index": 1,
      "action": "click #soak-heading-one in the canvas",
      "expected": "the Style panel shows the heading's fields",
      "observed": "the Style panel shows 12 controls for h2.heading",
      "status": "passed",
      "durationMs": 310,
      "artifacts": []
    },
    {
      "index": 2,
      "action": "set font size to 24px",
      "expected": "the canvas paints 24px and the file holds 24px",
      "observed": "the canvas painted 24px; the file still held 16px",
      "status": "failed",
      "durationMs": 420,
      "artifacts": ["step-02.png", "step-02.dom.txt"]
    }
  ],
  "consoleErrors": [],
  "networkFailures": [],
  "filesWritten": ["src/pages/index.astro"],
  "harnessErrors": [],
  "artifacts": ["step-02.png", "step-02.dom.txt"],
  "summary": "Step 2 failed: the file did not receive the committed value."
}
```

### Required fields

| Field | Rule |
|---|---|
| `schema` | Exact version string; a reader refuses an unknown major. |
| `feature` | Must match a feature-map ID. |
| `status` | `passed`, `failed`, `skipped`, `harness-error`. A claimed scenario that skips is a failure. |
| `commit`, `tree` | The source the run read; a dirty tree says `dirty: true` and lists the dirty paths. |
| `environment` | Platform, arch, Node, Electron, fixture, fixture version, seed, throttle. |
| `steps` | At least one; each has an action, expected, observed and status. |
| `consoleErrors`, `networkFailures`, `harnessErrors` | Explicit lists, even when empty. An unexpected console error fails the run. |
| `filesWritten` | Project-relative paths, no user home, no absolute paths. |

### Bounds

- at most 60 steps, 200 artifacts, 10 MB of screenshots per run, 1 MB of report;
- at most 2,000 characters per text field; long DOM excerpts are truncated with a marker;
- the runner stops at the first failed step unless `--continue` is given; the report says how many steps were not run;
- artifacts live in the output directory and are pruned after the retention period; the report names them, never embeds them.

## 4. Commit stamps

A commit may carry one or more trailers:

```
Verified: gate 8c1b2f0
Verified: verify:style/panel-edit seed=1234 commit=cac48d00
Verified: none — docs-only
```

| Stamp | Meaning |
|---|---|
| `Verified: gate <tree>` | A full, unsharded gate passed on this tree. The gate marker already proves this locally; the stamp makes it visible in `git log`. |
| `Verified: verify:<feature> seed=<n> commit=<sha>` | A verify run passed for that feature; the report is referenced by commit/tree and seed. |
| `Verified: none — <reason>` | The author states that no runtime verification was done. This is allowed; it is visible, not hidden. |

Rules:

- the stamp is written by the author or the runner, never invented by CI after the fact;
- `gate` and `verify` stamps are claims; the report is the proof. A stamp without an artifact is a warning in the verification report;
- a docs-only change may use `Verified: none — docs-only`; a protected change may not (the roadmap defines the protected set);
- start in **observe** mode: the commit hook parses and displays stamps, but does not block. After calibration, enforce only for protected paths.

The stamp is an index, not a signature. It tells a reviewer what to look for; the report tells them what happened.

## 5. Gate report

`npm test -- --report=<path>` writes a companion to the human output:

```json
{
  "schema": "stacki-gate-report/1",
  "tree": "8c1b2f0",
  "startedAt": "…",
  "finishedAt": "…",
  "builds": [{ "name": "build:contracts", "status": "passed", "durationMs": 1200 }],
  "suites": [{ "name": "renderer/style/firstStylesPanel", "status": "failed", "durationMs": 8400, "command": "node test/renderer/style/firstStylesPanel.test.js" }],
  "failures": [{ "name": "…", "outputTail": "…", "command": "…" }],
  "artifacts": []
}
```

The report is bounded (last 200 lines per failure), and the human output remains the primary view. CI uploads the report with the job; a failed job links to the artifact and prints the one command that reproduces the failure.

## 6. CI layout

A verify job uploads:

```
verification-<feature>-<sha>/
  report.json
  step-01.png
  step-02.png
  step-02.dom.txt
  console.log
  files.diff
```

The job summary shows: feature, status, failed step, expected vs observed, and the artifact link. A skip is printed as a failure for a feature that claims a scenario; a suite that skips because the fixture is missing is a harness error, not a pass.

## 7. Reading a failure

A good failure answers, in order:

1. **Which feature?** `style/panel-edit`.
2. **Which step?** Step 2, “set font size to 24px.”
3. **What was expected?** The canvas paints 24px and the file holds 24px.
4. **What was observed?** The canvas painted 24px; the file still held 16px.
5. **Where is the proof?** `step-02.png`, `step-02.dom.txt`, the console log.
6. **How do I reproduce?** `npm run verify -- --feature=style/panel-edit --seed=1234`.

If any of those is missing, the evidence is incomplete. A timeout with no step is not a verification result; it is a harness error.

## 8. Reproducibility

Every report records the seed, fixture version, platform, and tree. A timing or random failure must be reproducible from the report; if it is not, the scenario is not deterministic enough to be a gate. The runner should print the exact command, including `--seed`, on failure.

The verification environment must be self-describing:

- a fresh clone plus the documented install must reach the same typecheck and gate verdict;
- if `dist/` must exist before a check, the check says so and builds it, or fails with one instruction;
- a report names the build it read (`dist` tree or commit); a stale build is a harness error.

## 9. Privacy and safety

- The runner never opens a person's real project. It copies a named fixture into a temporary directory.
- `userData`, the keychain, and the window are isolated; the window is hidden; the Dock icon is hidden.
- Absolute paths, user names, environment variables, and secrets are never written into the report. A path is project-relative.
- Console/network logs are filtered for tokens and cookies; the report says what was redacted.
- Screenshots are of the fixture and the app UI, not of a person's files.
- The temporary directory is removed on success and failure; a failed run may keep it only under `node_modules/.stacki-verify/` with a stated reason and a size bound.

## 10. Schema evolution

The report is a boundary. Treat it like an IPC payload:

- a new field needs a version bump or a backward-compatible optional field;
- a reader parses the report with the same discipline as `shared/` (unknown keys refused or ignored by an explicit rule; bounds enforced);
- an old report remains readable for the retention period; the verification summary says which schema versions it can read.

A report schema change is a one-way door only if reports are archived; if reports are ephemeral CI artifacts, a version bump plus a new parser is enough. Decide before the first external consumer.

## 11. What evidence is not

- It is not a coverage percentage.
- It is not a screenshot diff.
- It is not a replacement for a contract test.
- It is not a claim that the feature is correct for every user; it is a claim that a named journey was exercised and the listed outcomes held.
