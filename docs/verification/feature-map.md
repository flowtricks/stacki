# Feature map: the validation contract

**Status: proposal.** The machine-readable map does not exist yet. This document defines it, gives the first entries, and says how it stays honest.

## 1. Why a feature map

The codebase already has a map of modules (`docs/codebase.md`) and a map of tests (`test/README.md`). Neither answers the question a request starts with: **which user journey is this, how does a person reach it, and what observable result proves it works?**

A feature map is that answer. It is not a test list and not a folder index. It is the shared vocabulary between:

- the person asking for a change (“the publish dialog hangs”);
- the agent making it (`feature: publish/publish-site`);
- the scenario that proves it (`test/integration/features/publishSite.js`);
- the reviewer reading the evidence (`report.json`, screenshots, `Verified:` stamp).

The map is also the coverage definition. A feature without a runtime scenario is either covered by a written reason or it is unverified; both states are visible.

## 2. What counts as a feature

A feature is a **user journey with an observable outcome**, not a source folder. Examples:

- “Edit an element's style on the canvas” is a feature.
- `src/features/style/` is an implementation area.
- “Open a project” is a feature even though it touches `src/app`, `electron/project`, and `src/features/welcome`.

A journey may cross several feature folders; the map entry names the journey, and the implementation area is a field.

## 3. Schema

The source of truth is `docs/verification/features.json`; `docs/verification/features.md` is generated from it. A proposed entry:

```json
{
  "id": "style/panel-edit",
  "title": "Edit an element's style on the canvas",
  "status": "active",
  "owner": "style",
  "risk": "data-write",
  "areas": ["src/features/style", "src/features/variables"],
  "entry": ["click an element in the canvas", "Style tab"],
  "selectors": ["#soak-heading-one", "Style panel: font size field"],
  "steps": [
    "click the heading in the canvas",
    "set the font size to 24px",
    "clear the value",
    "undo and redo the change"
  ],
  "outcomes": [
    "the canvas paints the new size",
    "the field, label, canvas and file agree",
    "undo restores the previous value in all four",
    "redo restores the new value in all four"
  ],
  "failureOutcomes": [
    "a refused write shows a reason and leaves the file unchanged",
    "a dev-server error shows the recovery notice, not a blank canvas"
  ],
  "fixture": "style-soak",
  "scenario": "test/integration/features/stylePanel.js",
  "evidence": ["report.json", "step-*.png"],
  "whyNoRuntime": null,
  "lastVerified": "pending"
}
```

### Field rules

| Field | Rule | Why |
|---|---|---|
| `id` | `area/journey`, lowercase, stable, unique; never a file path. | The ID survives refactors and is safe in a commit trailer. |
| `title` | A user goal, not an implementation noun. | If it cannot be said as a goal, it is not a journey. |
| `status` | `active`, `proposed`, `deprecated`. | A retired journey stays visible until its scenario and links are gone. |
| `owner` | One team or person. | A check with no owner is nobody's check. |
| `risk` | `data-write`, `release`, `ui`, `contract`, `low`. | Decides whether a failure blocks a release or opens a nightly issue. |
| `areas` | Every source folder the journey touches; at least one. | This is how changed paths select scenarios. |
| `entry` | The real user entry points: menu, shortcut, panel, command. | An agent must know how a person reaches the feature. |
| `selectors` | Accessible names, ids, or stable `data-*`; never CSS classes used for layout. | Styling changes must not break verification. |
| `steps` | Ordered user actions, at most 30. | A scenario is a script a person could follow. |
| `outcomes` | Observable assertions, each tied to a step or the end state. | “It works” is not an outcome. |
| `failureOutcomes` | At least one bad path: invalid input, missing server, refused write, conflict. | The failure path is where the product is least verified. |
| `fixture` | A named fixture from the fixture registry, not an ad-hoc temp site. | Reproducibility starts with the input. |
| `scenario` | One repository path, or `null` only with `whyNoRuntime`. | The map cannot point at a scenario that does not exist. |
| `evidence` | Report and screenshot names; the runner writes them. | The map says what a reviewer should look for. |
| `whyNoRuntime` | Required when `scenario` is null; a specific reason, not “covered by unit tests.” | It makes the gap a decision, not an omission. |
| `lastVerified` | Commit or report ID from the last passing run. | Stale evidence is visible. |

Bounds: at most 200 features, 30 steps, 40 selectors, 40 outcomes, 10 evidence names, 2,000 characters per text field. The map is parsed at the boundary like every other contract.

## 4. The first map

These are the first entries to write. They are chosen for risk and for the gaps the review found, not for even coverage of the folder tree.

| ID | Journey | Why first | Proposed fixture |
|---|---|---|---|
| `style/panel-edit` | Set, clear, undo and redo an element's style on the canvas. | The soak exists because jsdom missed real bugs; SP-03 and SP-12 are still open. | `style-soak` |
| `design-mode/copy-safety` | Edit a Design-mode copy and confirm the project folder is byte-identical. | Data safety; the soaks skip in Check because the fixture is not installed. | `lumos` + Design-mode overlay |
| `page/edit-undo` | Edit page text, undo and redo, save and read back. | The core contract every other feature depends on. | `lumos` |
| `publish/publish-site` | Publish a site to a fake local host and inspect the files and receipt. | Release-critical; the existing tests use fake hosts but not the real app. | `lumos` + fake host CLI |
| `recovery/compile-error` | Break the page, see the recovery notice, choose Undo, and return to a good render. | `docs/error-proofing.md` says this path is not verified end to end. | `lumos` |
| `component/insert` | Insert a component from the palette and confirm the import, placement and preflight. | The most common edit; pre-flight has a typed policy table. | `lumos-card` |
| `cms/content` | Edit a content-collection entry and refresh the page. | Data write with a schema boundary. | `cms` |
| `git/branch-commit` | Create a branch, commit, and resolve a conflict. | Data and recovery; local fake remotes exist. | `lumos` + bare repo |
| `ai/chat` | Send a prompt with an attachment, receive a tool call, and show the transcript. | Safety and transcript persistence; deterministic fake host exists. | `ai` |
| `settings/preferences` | Change a setting, restart the app, and see it persist. | Lower risk, but a clean end-to-end check of main/preload/renderer. | `lumos` |

The first five are the pilot. The rest follow once the runner and the evidence format are stable.

## 5. Coverage rules

The map is held by a policy test, not by review. The test should fail when:

1. a folder under `src/features/` has no entry with that area, or an explicit `whyNoRuntime`/`deprecated` entry;
2. an entry's `scenario` path does not exist;
3. an entry with `scenario` has no `outcomes` or no `failureOutcomes`;
4. an entry with `scenario: null` has no `whyNoRuntime`;
5. an entry's `areas` name a folder that does not exist;
6. a scenario exists in `test/integration/features/` but no entry claims it;
7. `lastVerified` names a report that is not in the evidence index;
8. the generated `features.md` differs from the JSON.

This is the same completeness-by-construction pattern as `PREFLIGHT_CHECKS`: adding a feature folder or a scenario without updating the map is a test failure, not a documentation omission.

## 6. Lifecycle

| Event | Required change |
|---|---|
| New user journey | Add a `proposed` entry with outcomes and a scenario plan; the owner is the team that ships it. |
| Behavior change | Update the entry's steps/outcomes in the same change as the code; the scenario must fail before the fix and pass after. |
| Refactor or move | Update `areas` and `scenario`; the ID does not change. |
| Feature removal | Set `deprecated`, keep the entry for one release, then delete it with the scenario. |
| Known defect | Add a `knownFailures` reference, not a weaker outcome. The outcome stays the desired behavior; the debt ledger says it is not met. |
| Scenario pass | The runner writes `lastVerified` with the commit and report ID. |

The owner is responsible for the entry. A stale `lastVerified` (older than the last change to an `areas` path) is a warning in the verification report, not a gate failure at first.

## 7. Selectors and fixtures

Selectors must be stable for people, not just tests:

- prefer an accessible name (`aria-label`, visible label) or an id that the product already owns;
- use `data-testid` only where no accessible name exists, and document why;
- never select by a layout class (`row`, `card`, `flex`) or a generated class;
- treat a selector as part of the feature contract: changing it is a behavior change and updates the scenario.

Fixtures are named, versioned inputs. The registry should list:

| Fixture | Shape | Used by |
|---|---|---|
| `lumos` | A small Astro site with pages, components, styles, content. | Most journeys. |
| `lumos-card` | One component with variants, slots, and required props. | Component insert, props. |
| `style-soak` | The soak page and stylesheet with the known targets. | Style panel, variables. |
| `cms` | A content collection and schema. | CMS, publishing. |
| `ai` | A transcript, attachments, and a fake agent host. | AI panel. |
| `large` | Generated pages and rules for scale. | Benchmarks and bounds. |

The fixture registry is a manifest, not a folder convention. A scenario names a fixture; the runner refuses an unknown name. Do not use a maintainer's real project.

## 8. Relationship to tests

- **Unit and contract tests** stay where they are. They prove the pure core; the feature map does not replace them.
- **Canvas and jsdom tests** stay fast. They are the first line, not the proof of the journey.
- **Runtime scenarios** live under `test/integration/features/` and are registered by the map. They are not discovered by the normal gate's `*.test.*` rule, because they need the real app and a fixture.
- **Source-text wiring tests** are guardrails. Where a feature-map scenario covers the same wiring, prefer the scenario; where it does not, keep the source test with a reason until an AST rule can replace it.

## 9. Anti-patterns

- A feature map that is a list of test titles. The map is user goals; tests are evidence.
- A map entry per source folder. That is `docs/codebase.md`, not a feature map.
- An entry with only happy-path outcomes. The failure path is required.
- A `whyNoRuntime` that says “unit tests cover it.” Say which observable behavior cannot be reached and why a runtime scenario is not worth the cost.
- Selectors copied from a snapshot. They break on the next layout change.
- A scenario that asserts implementation details (a specific IPC call) instead of the user-visible result. The IPC contract has its own tests.
- A permanent “known failure” in place of a weaker outcome. Keep the desired outcome; record the debt separately.
