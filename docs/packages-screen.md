# Packages screen: layout

Settings > Packages (⌥H), Desktop only. The behaviour (what is read, online checks, safe changes, undo) is in
`docs/packages.md`; this page is how the screen is laid out and why. Redesigned 2026-12-02 because the first
version stacked a manager line, three permanent health rows, a heading per group and tall cards, each with its
own (i) mark, so nothing guided the eye.

## Layout, top to bottom

| Part | Shows by default | Hidden until asked |
|---|---|---|
| Top row | One status pill ("All good", "1 security issue · 2 updates"), the manager name (`npm`), Add | Pill opens the health detail |
| Health detail (popover from the pill) | Problems first, then one line per check: Astro, package updates, security, each with its own state, its own action and its own "checked 2 minutes ago" | Each line's reason is a tooltip on the line |
| Job bar | Only while a change runs or just ended | Output |
| Search | Only with more than 8 packages | |
| Groups | Quiet small-caps label and count; "Needs attention" first and open | Collapsed groups; open state kept per project in browser storage (a convenience: blocked storage just forgets) |
| Package row | One line: logo, name, status marks (only when something needs a look), version at the end | Click, Enter or Space opens its details window; the row never grows |

## Why

- **One summary, details on demand.** Most visits need one fact: is anything wrong. The pill says it in two to
  five words; the detail is one click away and never pushes the list down.
- **Each check says what was checked.** "Last checked" alone did not say whether security was on. The detail
  lists Astro, updates and security separately: off ("Security check is off", Turn on), running (that line
  becomes a skeleton), done ("No known security issues", tick; or "2 security issues", Show), or not done
  ("Security not checked", Try again; the error itself is a toast). Never an inline paragraph.
- **One line per package.** Name and version are what people scan. Marks appear only for something to act on:
  security (red), needs a look (amber), update (blue, small or major), no direct use found (faint). Each mark has
  an accessible name and its explanation as a tooltip, so colour is never the only signal.
- **Descriptions only on demand.** npm descriptions are marketing text with Markdown; they are stripped to plain
  text, capped with an ellipsis, and shown only in the details window and the row's tooltip. The translated glossary
  sentence wins when Stacki knows the package.
- **No (i) marks.** The screen's one help is the tooltip on the manager name; statuses explain themselves through
  their own tooltips; group headings explain themselves through a tooltip on the label.
- **Colour only on marks.** Section headings ("Needs attention" included), chips, cautions and the pill's fill
  are neutral; "Needs attention" says what it is by coming first and open. Only small marks carry colour: red for
  security, the app's warning token for a real problem (a package warning, Node.js too old), the accent for updates.
- **Fills, not lines.** Rows sit on the panel; a hovered row gets the hover fill; the details window's sections
  sit on a second fill level. Nothing draws a border.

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

## A package's details window

Owner, 2026-12-02: the inline detail (description, chips, facts, parts, a 40-file list with "Show 34 more", then
Update and Remove at the very bottom) was a wall, and the actions scrolled away. The details now open in a window of
their own (`PackageDetailsDialog.tsx`, the app's `Popup` modal: focus stays inside, Escape and the close icon close
it, focus goes back to the row). Also reached from Add: a result for a package already in the project opens it.

- **Head**: the logo tile, the name, the installed version, the row's own status marks, close.
- **Body** (scrolls, stable gutter; sections on a second fill level, no lines), with a small Central icon per section:
  - **About**: the plain-words purpose (the package's own words say so in a tooltip) and "used for" chips.
  - **Versions**: installed, what package.json asks for, the newest (accent when newer), needed by; one plain verdict
    ("Version 3.13 is a small update, usually safe to take."); the package's own warnings.
  - **Security**: the check's state (off, no known issues, not checked) or each finding.
  - **Where it's used**: tabs by kind with counts (Components, Pages, Layouts, Config, Scripts, Other;
    `usedInGroups.ts`), over a list that scrolls inside the window, and a filter for more than 8 files. A row: the
    file's icon, its shortest unique name, "line 13" or "3 places"; full path in the tooltip; right-click copies it.
  - **Parts you use**: a compact list, most used first, filtered when long; a missing subpath keeps its quiet mark.
- **Foot** (never scrolls): Open on npm, then Remove and Update to X, each with its Central icon. Both close the
  window and open "Review changes" exactly as before (one undo step each). When nothing can change (only looking,
  another change running, another package manager) they stay, disabled, with the reason as their tooltip; Update is
  disabled with "Check for updates first" or "You already have the newest version" when there is nothing to take.

Opening a file (a "Used in" row or a part) closes the window, then opens the file in the code window at its first
place: the line is centred, the cursor sits on the token, and the whole line takes a fill that fades after 1.6 s
(still with reduced motion; `src/ui/codeRevealFlash.ts`, the same reveal setting traces use). With several places,
the code window's header says "1 of 3" with previous and next (`CodeSpotStepper.tsx`). The places come from the uses scan (`textSpots.ts`).

## Add a package

Before anything is typed: a short curated list by what designers add (Animation, UI and CSS, Icons and fonts,
Forms and data, Images; `addSuggestions.ts`), then Astro's integrations. Fonts open the Fonts screen instead of a
bare install. Typing searches the public registry (only what is typed is sent, after the one-time notice). Rows are
one line with a logo and a one-line purpose; quiet cautions (Few downloads, Deprecated, Runs a setup step, Needs its
setup step to work for packages such as sharp and esbuild) explain themselves in tooltips and never block.

## Width and input

Works from the 260px Settings panel to a wide window: rows never wrap, names truncate with an ellipsis (full name
in the row's accessible name), versions keep their column. Logical CSS only (RTL). Arrow keys move between group
headings and rows, Home and End jump, Enter or Space opens a package's details window.
