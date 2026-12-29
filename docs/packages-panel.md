# Packages panel: audit and redesign (2026-12-03)

Owner feedback: the settings-type panels were not done to a high enough standard; the Packages panel needs a major
design and functional improvement, not a restyle. This page is the audit of the panel as it stood on main at
`673f986cf`, and the decisions the redesign took. Behaviour that did not change (what is read, consent, the safe
installer, undo) stays in `docs/packages.md`; the layout is in `docs/packages-screen.md`.

## What it did

- Settings > Packages (⌥H), Desktop only. Studio had no Packages view at all.
- Top row: one status pill ("6 to look at"), the manager's name (`npm`), a text "+ Add" link. The pill opened a
  "Project health" popover: Node.js, packages that need a look, Astro's update, package updates, security, each with
  a button.
- A filter field from 9 packages up; groups "Needs attention", "Runs your website", "Helps build it",
  "Not recognized", in small capitals, collapsible.
- One-line rows: logo, name, icon marks (security, warning, update arrow, no use found), version.
- A row opened a details window: About, Versions, Security, Where it's used, Parts; Remove and Update in the foot.
- Add a package: curated suggestions, then a registry search; picking a result showed its facts, "Needed by" and
  switches; "Review changes" showed the command and package.json before anything ran.
- A change ran in the background (save point, install with scripts blocked, test build, put back on failure) with
  a status toast and a thin job bar; one package at a time; one undo step.

## Package manager choice

- Detected from package.json's `packageManager` field, else the lockfile (`package-lock.json`, `pnpm-lock.yaml`,
  `yarn.lock`, `bun.lock`/`bun.lockb`), else npm, searching no higher than the workspace or repository.
- Lockfiles of all four are read as data for installed versions and the security check.
- Commands exist for all four (`packageCommands.ts`), but changes were gated to **npm with a lockfile**
  (`changeBlockOf`); pnpm, Yarn and Bun projects only looked, and said so in a chip.
- pnpm changes too since 2026-12-28 (`docs/packages.md`, pnpm). Bun since 1.4.38 (1.3.0 or newer, with a text
  `bun.lock`). Yarn keeps the gate (`other-manager`: its runs are not tested end to end yet), and the panel says it in plain
  words in the panel's footer, with a "?" that explains what a package manager and a lockfile are.

## What was confusing

| Problem | Why it hurt a designer |
|---|---|
| The pill ("6 to look at") was the only entry point to updates and security | Nothing said "keep things up to date"; the main job was hidden behind a count |
| Groups by build role ("Runs your website" / "Helps build it") | That is dependencies vs devDependencies in other words: a developer's split, not what the package is for |
| "Needs attention" pulled rows out of their group | The same package moved between groups as checks ran |
| Jargon with no explanation: `^3.12.5`, "package.json asks for", "Needed by", lockfile, peer | No "?" anywhere; the old design removed every help mark |
| Add was a text link beside the pill | The first thing a designer does looked like a secondary action |
| Search results squeezed the name to "astro-i…" to fit downloads, maintainers, license and date on one line | The name, the one thing to read, was cut first |
| Output of a run only from the toast | Once the toast went, the log was hard to reach |
| Empty project: a line of grey text | No next step |

## What was missing

- Update several packages at once (the plan said one at a time; the owner now asks for an update-all review with
  majors flagged).
- Help ("?") for every concept: package, integration, dependency vs dev dependency, version ranges, major vs minor,
  lockfile, package manager, why an update can break the site, peer dependencies.
- Registry facts for an installed package: README summary, homepage and repository links, license, size.
- A "still used in N files" warning on Remove itself (it was only inside the review).
- Determinate install progress and an output window reachable from the progress row.
- An offline state (the checks failed with a toast and nothing on the panel said why).
- An empty state card; a Studio view that says packages change in Desktop.

## Redesign decisions

- **Lead with the two jobs.** A blue "Add package" button and a "Keep things up to date" row (status, last check,
  one button: Check, Review updates, or nothing when current). The health popover is reached from that row.
- **Group by purpose**: Astro and integrations, Design and UI, Fonts, Tools, Other (last). Derived from the
  glossary, the integration flag, the name and the uses read from the files. Dependencies vs devDependencies is shown
  only in a package's details.
- **Update all, reviewed**: a dialog lists every update; small (patch or minor) updates are ticked, major ones are
  listed apart, unticked, with a plain warning. It runs as one change (one save point, one test build, one undo step).
- **Every concept gets a "?"** (the Props panel's `PropTip`), with strings in all 18 languages; a test fails when a
  control has neither a help topic nor a stated reason it explains itself.
- Install progress is a row with a determinate bar by phase; "Details" opens the output in a window with
  highlighted logs; failures are toasts with "Show output".
