# Site settings screen design

How Settings > Site looks, and why. What it reads and writes is in [site-settings.md](site-settings.md); this page
is only the design.

## The problem it fixes

The first version drew every setting as its own rounded card, put an info mark after every heading and every row,
gave headings no icon, and drew Hosting and add-ons in a different, unfinished layout (a full-width "Manage in
Packages" bar, loose labels). In a narrow side panel that read as heavy and flat: many equal boxes, no landmarks.

## The design

| Part | How it looks | Why |
|---|---|---|
| Group | A quiet heading (small Central icon, title) over one list. The rows share **one** subtle fill per group. | Few calm blocks instead of a card per setting; the icon is a landmark when scanning. |
| Row | One line: small icon, label, control at the end. Rows are set apart by spacing; a row fills only on hover or focus. | Owner rule: backgrounds, never borders or dividers. Compact rows fit the narrow panel. |
| Help | The label's tip (resting pointer, or keyboard focus into the row). No info marks. The group's help is the tip on its title. | One help affordance per thing, and the screen stops reading as a list of "i" buttons. |
| Dropdown | The app's `Dropdown`, compact, as wide as its value (180px in a narrow panel, 240px wide). With nothing written, the first choice "Default: …" shows dimmed. | Shows the current value at a glance; the dim value says "Astro's default" without a paragraph. |
| Switch | The app's `Switch`; its on colour is unchanged. Space toggles it. | |
| Text input | Small (port, base path) sits at the line's end. Wide (web address, image domains, languages) sits beside the label when the group is at least 480px wide and drops under the label in a narrow panel (a container query). | Inputs get width only when they need it. |
| Reset | A small undo icon at the row's end, shown on the row's hover or focus (always on touch screens). | Available without making every row a row of buttons. |
| Set in code / written another way | A quiet chip (its explanation is its tip) and a `{}` icon to open astro.config. A value written another way shows under the label, highlighted. | Same row shape as every other setting. |
| Load links ahead | Two rows: the mode, then "When to load" indented under it, only once it is on. | One control per line instead of two dropdowns stacked in a card. |
| Hosting and add-ons | The same rows. Hosting mode uses Page settings' words ("Build once (SSG)" / "Build on each visit (SSR)"), read-only. Adapter shows its package with the host's mark (Vercel, Netlify) or a plug. Add-ons are quiet chips under the label with a small "Manage in Packages" text action. Environment variables show a count ("2 declared") with the names as chips and `{}` to open the config. Redirects show the count and "Open". An empty row is one quiet value ("None", "None declared"). | No special layout; nothing here is edited (mode is per page in Page settings, the adapter belongs to publishing, add-ons to Packages). |

Colours: blue only where it already was (primary buttons, a switch that is on). Values are `--text-dim`, icons
`--text-faint`.

## Layout, direction, keyboard

- Narrow (from the panel's 260px) and wide both work; nothing scrolls sideways.
- All spacing is logical (`inline-start`/`inline-end`), so the screen mirrors in right-to-left languages; values
  take their direction from their own text (`unicode-bidi: plaintext`), so a package name reads correctly.
- Each row is a labelled group (`role="group"`, `aria-labelledby` the label, `aria-describedby` the help), so a
  screen reader names the row before its control. Tab follows the rows in order; keyboard focus shows the row's tip.
- Focus rings use the accent outline on chips, actions and icon actions; dropdowns and inputs keep their own.

## Shared pieces

The list is shared UI in `src/ui/settingsList/` so other settings screens can match it:

| File | What |
|---|---|
| `SettingsGroup.tsx` | Heading (icon, title, help tip) and the group's one fill. |
| `SettingsRow.tsx` | One row: icon, label with its help tip, `control`, `wide`, `below`; a `follow` tone for an indented row. |
| `SettingsRowParts.tsx` | `SettingsValue`, `SettingsChip`, `SettingsAction` (small text action), `SettingsIconAction` (`hover` or `always`). |
| `useHelpTip.tsx` | The label's tip: pointer rest, keyboard focus, Escape; drawn with the app's one dark tooltip. |
| `settingsList.css` | The look, including the container query and the compact dropdown. |

The screen's own files are in `src/features/siteSettings/`: `SiteSettingsScreen.tsx` (frame), `SiteField.tsx`
(one setting as a row), `SiteControls.tsx`, `SitePrefetch.tsx`, `SiteLanguages.tsx`, `SiteCodeState.tsx`,
`SiteFacts.tsx` (Hosting and add-ons), `SiteSource.tsx` (the status line), `siteIcons.ts` (every icon) and
`siteFieldValues.ts` (pure conversions).

## Icons

All Central (docs/central-icons.md). Added for this screen from the Central v1.35 Figma file: `translate`,
`lightning`, `shield`, `cloud`, `flag-1`, `redirect-arrow`, `puzzle`. The rest were already in the repository.
