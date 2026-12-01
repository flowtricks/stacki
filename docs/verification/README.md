# Verification and validation plan

**Status: proposal for review.** Nothing in this folder is built, and no source change is implied yet. The package records the verification-first review of the `cac48d00` tree (1.4.22) and turns it into documents a later implementation can follow.

**Why this exists.** Stacki's static gate is strong: strict TypeScript, hand-written boundary parsers, custom lint rules, a policy scan, a round-trip corpus, a deterministic editor-core simulator, and a real-app soak harness. The weak part is the loop around them. The best oracle — the real desktop app driven by real input — is opt-in, skips on a clean CI runner, and leaves no durable evidence. The checks that judge a change can also be weakened by that change. This package defines the missing loop before anyone writes the code for it.

## Verification and validation

The two words are used deliberately:

- **Verification** asks whether the change does what it says: the scenario ran, the outcomes held, the failure path behaved, and the evidence is attached.
- **Validation** asks whether the change is the right one: the feature map says which user journey it serves, who owns it, and what outcome a person should see.

The feature map is the validation contract. The scenario and its report are the verification evidence. Neither is a replacement for the other.

## The target loop

```
request
  → feature map entry (user goal, entry points, outcomes)
  → runtime scenario (real app, disposable fixture, real input)
  → report.json + screenshots (steps, observed state, console errors, files written)
  → `Verified:` stamp and CI artifact
  → human reviews evidence, not only the diff
```

A short version of this loop must fit inside the PR loop. The long version belongs in a nightly job. Neither belongs only on a maintainer's Mac.

## Documents

| Document | Audience | Question it answers |
|---|---|---|
| [strategy.md](./strategy.md) | Everyone | What is wrong with the current loop, what is the target model, and what principles govern the work? |
| [feature-map.md](./feature-map.md) | Feature owners, agents | Which user journeys exist, how are they described, and what proves each one works? |
| [evidence.md](./evidence.md) | Implementers, reviewers | What is a verify report, what does a commit stamp mean, and how is evidence stored and read? |
| [integrity.md](./integrity.md) | Reviewers, gate owners | How do we stop a change from weakening the checks that judge it? |
| [review.md](./review.md) | Reviewers | What should a reviewer ask for, and when is a change done? |
| [roadmap.md](./roadmap.md) | Owners, planners | In what order do we build this, what are the acceptance criteria, and how do we measure success? |
| [decisions.md](./decisions.md) | Owners | What decisions are one-way doors, and why were they made? |
| [dx-review.md](./dx-review.md) | Owners, implementers | What does the loop cost today, which items come first, and how do we stop a gate from becoming permanent friction? |
| [dx-plan.md](./dx-plan.md) | Owners, implementers | In what order do we build it, what ships together, and what measurement closes each wave? |
| [dx-decisions.md](./dx-decisions.md) | Owners | Which option wins for each open call, on what criteria, and what would reverse it? |

## How to use the package

- **A decision maker** reads `strategy.md`, then `decisions.md`, then the phase table in `roadmap.md`.
- **A feature owner** starts with the entry in `feature-map.md`, then writes the scenario and reads `evidence.md`.
- **An implementer** reads `feature-map.md` for the schema, `evidence.md` for the report, and `roadmap.md` for the work item.
- **A reviewer** uses `review.md` and `integrity.md`; the review rubric is deliberately short.
- **An agent** should be pointed at `feature-map.md` and `evidence.md`; the eventual `npm run verify` command is the only entry point it needs to learn.

The existing documents remain normative:

- `AGENTS.md` — the engineering standard.
- `docs/enforcement.md` — which rule is held by which check.
- `docs/contracts.md` — the contract surface and invariants.
- `test/README.md` — how the gate and the round-trip corpus work.
- `docs/codebase.md` — the architecture and directory map.

This package does not edit those files. Where it proposes a change to a gate file, the work item says so and needs a human's approval.

## Sources

This package is built from two public sources plus the repository review:

- **Lauren Tan (poteto), “All Code Is Slop (Except Mine)” — AI Engineer 2025.** [Talk page](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine) · [Written transcript](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine.md). The inverse trust pyramid (codebase, static analysis, verification, prose, human review); feature map + CLI + screenshots; property and formal verification; “whenever you correct your agent, add a lint rule or eliminate the problem.”
- **The Claude Code team, “How the Claude Code team thinks about verification.”** [Article](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/). E2E, property, and differential tests; the `verify` skill; checks that cannot modify themselves; verification stamps and observe mode; testing the checks against what actually mattered.

An agent reading only this folder should start with `strategy.md`, which restates the parts of both sources that the plan depends on.

## Evidence base and honesty

This is a **static review** of the tree, not a claim that the full 1,588-suite gate passed. The sources above are the reason the plan exists; every recommendation below is an adaptation to this repository, not a copy of either source. I read the gate, the harnesses, CI, the policy scripts, and the docs, and I ran targeted checks while restoring the local install. The full gate was not run for these documents.

One incident is part of the evidence. The first check run in this work failed with what looked like a hundred type errors: missing `@huggingface/transformers` and `onnxruntime-web`, a partially built `dist/`, and tests importing `#dist/...` modules that were not there. `npm ci` and the post-install build fixed them; `npm run typecheck` then passed. The errors were environmental, but the lesson is a verification requirement: **a check that cannot be reproduced from a clean checkout is a verification defect, not a code defect.** `roadmap.md` treats this as work, not an anecdote.

## Non-goals

- Running the full soak matrix on every pull request.
- Pixel-perfect screenshot comparison as the primary oracle.
- Replacing the custom gate or adding a second test runner.
- A coverage percentage target.
- TLA+ or Lean for UI behavior.
- Permanent known failures, permanent quarantine, or permanent auto-reruns of real test failures.
- A generic "AI reviewer" layered on top of the gate.

## Definition of success

A person can ask, for any protected change: **which user journey is this, what proved it, and where is the evidence?** The answer is in the repository and CI, not in a chat log. A green check means the check ran and the evidence exists; a red check says which step failed and what was observed. The checks cannot be quietly weakened by the change they judge.

## Open questions for the owner

1. **Ownership.** Who owns the feature map, the nightly triage, and the debt ledger? A check with no owner will not be kept honest.
2. **Protected set.** Which journeys block a release, and which are advisory? Start with data writes, publishing, and recovery; do not make every UI journey a release blocker.
3. **Evidence retention.** Are verify reports and screenshots kept for 7 days, 30 days, or per release? The schema decision depends on whether old reports must remain readable.
4. **Generator dependency.** Is one small in-repo generator plus a shrinker acceptable, or is `fast-check` worth a written dependency justification? The properties matter more than the library.
5. **Branch protection.** Can the repository require CODEOWNERS review for gate paths in GitHub? If not, the test-integrity check is the only enforceable layer.
6. **Platforms.** Is the short smoke macOS-only (matching the pointer soaks), or must Linux and Windows run it too? Every platform adds cost and a failure mode.
7. **Budget.** What is the p95 ceiling for the short smoke, and who cuts a scenario when it is exceeded? A slow smoke that agents skip is worse than no smoke.
