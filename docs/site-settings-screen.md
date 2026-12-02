# Site settings screen design

How Settings > Site looks, and why. What it reads and writes is in [site-settings.md](site-settings.md); this page
is only the design. The person using it is a designer or a client, not a developer: calm, clear and scannable
comes first.

## History

1. **First version:** a rounded card per setting, an info mark after every heading and row, no icons, and Hosting
   and add-ons in a different, unfinished layout. Heavy and flat.
2. **First redesign:** groups with icons, compact one-line rows, help as tips. Still busy at 380px: an icon on every
   row (some repeated), controls right-aligned at different widths so both edges zig-zagged, "Default: …" in
   dropdowns (read as a value, and cut short), a grey block per group, a chip and two `{}` buttons competing, and
   all 16 settings at the same level.
3. **This design (second pass):** what follows.

## The design

| Part | How it looks | Why |
|---|---|---|
| Header | One line: the file as a small chip (`astro.config.mjs`, opens it in the code window), warnings only when the screen only looks, and `{}` for the whole file at the end. The Astro version and what the screen is for are the chip's tip. | Three small things became one; the version is rarely needed. |
| Find | A search field ("Find a setting") and a quiet "Changed N" toggle. The search matches labels (at most 64 characters), marks the match, opens a folded group that holds one, hides rows, subheadings and groups without one, and says "No settings match" in one quiet line. "Changed" leaves only settings that differ from Astro's default. | 16+ settings in a narrow panel need a way straight to one. |
| Groups | Three, by how often they are needed: **Basics** (web address, base path, ending slash, languages) open; **More options** (page files, images, speed, preview, security as plain subheadings) folded; **Hosting and add-ons** folded. Folds are remembered per project (this viewer's local storage). | Rarely used settings stop competing with the ones most sites set. |
| Group heading | Small capitals, one distinct Central icon (globe, gear, cloud), the count of changed settings, a chevron when it folds. Groups are separated by whitespace only: no fill, no card. | The only icons on the screen, so they stay landmarks. |
| Row | Plain text label, no icon. Narrow: the control below the label at full width, so every control shares one left edge and one width; a switch is the only control beside its label. From 560px: two aligned columns, the control column 280px wide for every row. | No right-aligned controls of different widths; edges line up. |
| Value | Dropdowns show the value in effect in plain words ("Either way", "Folders (about/index.html)", "Not set"), never "Default:". Full width, so never cut short at 380px. | The prefix read like part of the value. |
| Changed | A small dot after the label (its tip: "Changed from Astro's default") and a reset icon at the end of the label's line on hover or focus. | Default is the quiet state; only a change is marked. |
| Set in code | The value's place shows one quiet read-only value ("Set in code", or the value as written in code type) with `{}` at its end. Why it is read-only joins the label's tip. | One element instead of a chip, a `{}` and a floating button. |
| Hosting and add-ons | The same rows. Hosting mode and adapter are custom dropdowns (Page settings' words; the adapters' brand marks, the publish host's first), each change reviewed before it is written, one undo step; "each visit" with no adapter opens Page settings' "Add a server adapter". Add-ons are one quiet block per `integrations` entry: data options are real controls (reviewed), code options are highlighted, read-only, "Set in code" with `{}` to the line. Environment variables (with `{}`) and the redirect count stay read-only. "Manage in Packages" and "Open" are small text actions at the end of the label's line. A row that cannot be changed is disabled with the reason as its tip. | Same pattern everywhere; installing an add-on stays in Packages. |

Colours: blue only where it already was (primary buttons, a switch that is on). The search match uses the app's
amber tint; values are `--text-dim`, quiet values and icons `--text-faint`.

## Layout, direction, keyboard

- One rule for every row, from the 260px panel up; nothing scrolls sideways. The width switch is a container query
  on the group, so it follows the panel, not the window.
- All spacing is logical (`inline-start`/`inline-end`); values and inputs take their direction from their own text
  (`unicode-bidi: plaintext`), so a package name or address reads correctly in a right-to-left language.
- Each row is a labelled group (`role="group"`, `aria-labelledby` the label, `aria-describedby` its help). Tab
  follows the rows; keyboard focus shows the row's tip; Space toggles a switch; a folding heading is a button with
  `aria-expanded`; Escape clears the search.

## Shared pieces (src/ui/settingsList/)

| File | What |
|---|---|
| `SettingsGroup.tsx` | `SettingsGroup` (icon, title with help tip, `count`, optional `fold`, `action`) and `SettingsSubgroup` (plain subheading). |
| `SettingsRow.tsx` | One row: `label`, `help`, `cues`, `actions`, `control` with `controlKind` (`field` or `switch`), `below`, `attributes`. No icon. |
| `SettingsRowParts.tsx` | `SettingsValue`, `SettingsReadOnly` (read-only value in the control's place, `lead`, `end`), `SettingsChangedDot`, `SettingsChip`, `SettingsAction`, `SettingsIconAction`. |
| `settingsQuery.tsx` | The bounded search: `settingsQueryOf`, `settingsMatch`, `settingsMatchParts`, `SettingsQueryProvider`, `HighlightedLabel`. |
| `useHelpTip.tsx` | The label's tip: pointer rest, keyboard focus, Escape. |
| `settingsList.css` | The look and the one layout. In the wide layout the label line is the field's height and starts level with the control's top, so a tall control (a list, a pair of menus) keeps its label beside its first line. |

Settings > Config is drawn in the same design on the same pieces ([config-options.md](config-options.md)); its
folds are kept under their own storage key, so the two screens never fold each other's groups.

The screen's own files are in `src/features/siteSettings/`: `SiteSettingsScreen.tsx` (frame), `SiteSource.tsx`
(header), `SiteFilters.tsx` (search and Changed), `SiteGroups.tsx` (the three groups), `siteLayout.ts` (placement
and filtering, pure), `siteFolds.ts` (remembered folds), `SiteField.tsx`, `SiteControls.tsx`, `SitePrefetch.tsx`,
`SiteLanguages.tsx`, `SiteCodeState.tsx`, `siteChangedParts.tsx`, `SiteFacts.tsx` (Hosting group), `hosting/` (mode and
adapter rows, their review), `integrations/` (Add-ons blocks, option controls, review), `siteIcons.ts`,
`siteFieldValues.ts` and `SiteAllOptions.tsx` (the "All config options" link to Config at Site and URLs).

## Icons

All Central (docs/central-icons.md): `globe` (Basics), `settings` (More options), `cloud` (Hosting), and `plug` for
"None" and an adapter Stacki does not install. Adapters and add-ons carry their brand marks from the one logo set
(`src/ui/brandLogos`), with Central `box` for an add-on that has none. `cloud` was imported from the v1.35 Figma file
(variants 5606:55146 and 5606:55176); the row icons the first redesign imported were taken out again with the row
icons themselves.
