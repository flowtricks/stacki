# Packages screen: layout

Settings > Packages (⌥H), Desktop only; hosted Studio lists Packages as a notice that says packages change in
Desktop. The behaviour (what is read, online checks, safe changes, undo) is in `docs/packages.md`; the audit and the
decisions behind this layout are in `docs/packages-panel.md`. Redesigned 2026-12-03 after the owner found the settings
panels below standard: the panel now leads with what a designer does here.

## Layout, top to bottom

| Part | Shows | Behind it |
|---|---|---|
| Add package | The one blue button, full width | The Add a package window |
| Update cards | An Astro card only when a newer Astro exists (logo, "Astro 7.4.14 is available", muted "You have 7.4.13", Update Astro: blue when it is the only action; a major one opens Review); a Packages card ("3 updates · 1 major" with Review, security as its muted second line with a refresh); one calm line "Everything is up to date · checked yesterday" when nothing needs doing; problems as compact rows of their own | Nothing: no "…", no popover (owner, 2026-12-04) |
| Progress row | Only while a change runs: logo, "Updating 2 packages", "Step 2 of 4 · installing", a determinate bar, Details, Stop | Details opens the output window |
| Filter | From 6 packages | |
| Sections by purpose | Astro and integrations, Design and UI, Fonts, Tools, Other (last); each heading has a "?" | Open state kept per project in browser storage (a convenience) |
| Package row | One line: logo, name, marks (an update badge names its version: "↑ 3.13", amber for a major one), version | Click, Enter or Space opens the details window |
| Footer | "npm · package-lock.json" with a "?" (package manager, lockfile); a look-only chip on its own line | |

An empty project shows one card: icon, "No packages yet", one sentence, the blue Add package button.

## Keep things up to date

| State | Status line | Button |
|---|---|---|
| Not allowed or never run | Not checked yet | Check |
| Checking | A skeleton line | Check (off) |
| Offline (the browser says so, or the last check could not reach the registry) | You’re offline (the "?" says what still works) | Try again |
| Failed for another reason | Couldn’t check (the reason is a toast) | Try again |
| Found updates | "3 updates · 1 major" (Astro has its own line above) | Review (blue) |
| Up to date | "Up to date · 2 minutes ago" | None; Check again is on the security line |

## Update packages

Review opens a window listing every update: small ones (minor or patch) first and ticked, major ones apart and never
ticked for you, each one line (tick, logo, name, "3.12.5 → 3.13"). With only small updates ticked the button says
"Update 2 packages" and runs at once (one save point, one test build, one undo step; the toast offers Undo). A tick
on a major one turns it into "Review 3 updates", which opens Review changes with the command and package.json first.

## Help

Every idea that could confuse a designer has a "?" (the shared `src/ui/HelpTip.tsx`) with one or two plain sentences
in every language (`packages.help.*`): package, integration, each group, dependency or dev dependency, version ranges,
small or major updates, why an update can break a site, lockfile, package manager, peer warnings, security,
deprecation, install scripts, undo, downloads, where it's used, offline. Every control carries `data-help` (its topic)
or `data-plain` (a reason it explains itself, from `PLAIN_REASONS` in `helpTopics.tsx`); the screen test fails on a
control with neither.

## A package's details window

One surface, no stacked cards (owner, 2026-12-03; `PackageDetailsDialog.tsx`, `PackageFacts.tsx`):

- Head: logo, name, installed version, marks, close. The purpose is the lead line under it (Stacki's words, else the
  README's opening paragraph, else the package's own description).
- One aligned two-column list (one label column, labels muted, values regular, versions in the code font), grouped
  by spacing: Version ("6.0.3 → 7.0.2" with a Major chip), Range (with its "?"), Used by (with "Not imported in your
  code" when no use was found); Security; License, Size, Weekly downloads (compact). Only Range and Major carry a "?".
- Where it's used and Parts you use under plain headings; the links as a row of small buttons (Website, Source, npm).
- Foot: a major update's calm callout (amber icon, one line, "See what changed" to the GitHub releases page when the
  repository is on GitHub), then Remove (its tooltip says when the package is still used) and Update to X.

## Width and input

Designed for 280px and held at 280, 340 and 380px by the screen test: nothing runs past the panel's padding, no
control or label wraps, long names cut with an ellipsis, every "?" sits on its label's middle, text reads at 4.5:1,
nothing draws a border. Logical CSS only (RTL). Arrow keys move between headings and rows, Home and End jump.

## Logos (owner-requested exception to "Central icons only")

Each row starts with a 20px tile, drawn by the app's one brand-logo system (`src/ui/brandLogos/BrandLogo.tsx`, shared
with the robots.txt editor's crawler rows). Common packages show their brand mark: simple-icons 16.37.0 (CC0),
vendored as individual SVG files in `resources/brandLogos/` (outside the source tree, which holds code only) with the
licence, the trademark disclaimer and a provenance note; their path data is copied byte for byte into
`src/ui/brandLogos/brandLogoPaths.ts` and drawn as an `<img>` of a data URL (never injected as markup, never fetched).
Vendored, not a dependency: 54 files in the one set, under 128 KB, against a package of thousands. The Packages
screen keeps only its mapping, an explicit table in `src/features/packages/packageLogoTable.ts` (exact names, then a
few scopes such as `@astrojs/*` and `@tailwindcss/*`); `@fontsource/*` gets Central's font icon and everything else
Central's box, in the same tile, so rows align. Every mark sits on the one dark tile, never a white one: one rule,
`src/ui/logoTile.ts` (`logoFillOf`), draws it in its brand colour when that reads at 3:1 or better, lightens a
darker brand colour just enough (ESLint stays purple), and draws a black or grey mark (Vercel, Bun) in a light
neutral. Lenis's mark was supplied by the owner (its own 38 x 38 box, noted in NOTICE.md) and follows the same rule.
Brand marks belong to their owners and only identify the package.

Before the update check has run, one setup card stands in for the Packages card (owner, 2026-12-04): with security
off, Central's shield, "Security check is off", one muted line and ONE blue Turn on (it allows the check and runs it at
once, together with the update check, the line turning into a skeleton); with security on, "Not checked yet" and ONE Check now. Under 280px of room the
action moves under the words, full width.
