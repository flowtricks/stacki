# Fonts screen design

Settings > Fonts after the owner's review of 2026-12-02 ("overwhelming": every card a tall stack, all open at
once). The rules below say what changed and why. Behaviour behind the screen is in `docs/fonts.md`.

## The list

| Decision | Why |
|---|---|
| A font is **one row** when closed: "Aa" tile and name drawn in the font, one quiet line (weights · italic · provider), role chips ("Headings", "Code"), `{}` and a chevron. | A designer scans a list of names in their own face; everything else is on demand. |
| **One card open at a time**, remembered per project. | Two open cards push the rest off the panel; coming back shows the same one. |
| **One surface per row** (`src/ui/rowSurface.css`): the row is the fill, the trigger inside draws none; hover, pressed, selected and focus are fills defined once. | The base button rule gave the inset trigger its own smaller hover fill that clipped the last line. Packages rows had the same bug and now use the same classes. |
| The "Aa" tile is darker than every row state. | It must not vanish into the hover fill (the Chromium test measures the contrast). |

## An opened card

Flat sections in one fill under the row, separated by space, no card in a card, no borders.

| Section | Content | Why |
|---|---|---|
| Preview | One line, typed straight into the font, plus the app's own `DragSlider` (`src/ui/DragSlider.tsx`, the Style panel's slider: arrows, Shift ×10, Home/End). Text and size are kept per project and shared by all cards and the "not set up" rows. | One field, not a field and a copy; one slider look and keyboard everywhere. |
| Name and variable | The font's name and its main CSS variable, edited in place. Enter or leaving the field checks it (`shared/properties/fonts/fontRename.ts`); a refused name is a toast, an accepted one opens Review changes. An online font's name is read-only (the provider names it). | Renaming is a field, not a dialog behind a menu. |
| Weights and styles | One strip of only the weights the font comes in, each drawn in its weight (loaded: accent fill; offered: grey fill), italic as the last chip, and a quiet summary ("3 of 9 weights · Light to Bold · with italic"). A variable range (`"300 700"`) is summarised and locked, with a tip. | Nine dim and bright chips plus a switch did not scan. |
| Used for | Read-only: the role variables that point at the font as copyable chips, behind "+N more". Shown only when there are any. Roles are set in the Variables panel. | The owner sets roles in the Variables panel; a dropdown of raw variable names here confused. |
| Where it is used | Closed: "Used in 24 places". Open: one row per file: a file-kind icon (the Files panel's and Audits panel's icons), the file name (a folder hint only when names collide) and a plain kind ("Loaded here", "Style"), no line numbers; a row opens the file at its first use; a page of 8 files with "Show more"; a scroll box with a stable gutter. | Twenty usage lines were most of the card's height. |
| Advanced | Closed. Six collapsible groups (Fallbacks, Loading, Languages and files, Variable font axes, OpenType features, Width), each with an icon, a one-line summary, a changed mark and one reset for the whole group (one review, one undo). | Few people need it; a flat form of fifteen settings was a wall. |
| Actions | "Replace…" visible; `⋯` holds Copy variable and Remove (red, last). | A red button in the main flow invited accidents; Remove still goes through Review changes. |

## `{}` code view

The `{}` on a row switches that card between controls and its astro.config entry, exactly as written, in the
highlighted editor. With change rights it is editable: "Review changes" sends an `entry-code` change that is
written only when it reads back as a plain entry of the same font, every other entry unchanged (one undo step,
recovery journal). The controls stay mounted underneath, so switching back keeps what was open, typed or drafted.
Leaving with unreviewed edits asks first. "Not set up" rows show their `@font-face`, link or import read-only.

## Advanced settings

Only keys the provider takes in the installed Astro (7.4.13's `FontFamilySchema`); each tip says what a setting
does and "Astro 7.x reads this setting". The settings sit in six collapsible groups, each with a Central icon, a
one-line summary of its values, a mark when it differs from Astro's default, and one reset that takes every
written key of the group out as one change (the `advanced` request's bounded `also` list): one Review changes,
one undo step. Every other edit is one key of one entry. A value written as code shows "Set in code" and is never
rewritten or reset; `{}` is the way to it.

| Group | Built | Control |
|---|---|---|
| Fallbacks | fallbacks | Rows drawn in their own font: drag to reorder (the shared insertion line shows where; the grip lifts a row for the arrow keys, ReorderGrip.tsx), and remove; one searchable dropdown of generic families and system fonts, plus "Another font name…"; a sample line in the fallback stack. |
| Loading | optimizedFallbacks, display | Switch (default on); dropdown with a plain-words line under each value. |
| Languages and files | subsets, formats, unicodeRange | Chips with plain-words tips (latin: English and most Western European languages); formats limited to what the provider serves; unicode presets plus the raw field with its check and a character count. |
| Variable font axes | variableAxis (Google) | Per axis: friendly name, tag as code, two linked `DragSlider`s (lowest, highest) that never cross, a sample line; registered axes not listed are one-tap "Add". |
| OpenType features | featureSettings, variationSettings | Common features as chips in plain words with the tag as code (not set, on, off), "Add custom" for raw tags; variations as friendly-named sliders. |
| Width | stretch | Dropdown of keywords; a written percentage is kept as its own choice. |

| Also | Control |
|---|---|
| Provider | The call (`fontProviders.google()`) as code, and a dropdown: Google, Fontsource and Local open Replace for the same family; Bunny, Fontshare, Adobe and NPM are listed disabled. |

Not built: **preload** (it is a `<Font preload>` attribute on the tag, not a config key; the setup window sets
it), **changing provider in place** (different files: Replace is the safe route), **googleicons and glyphs**
(other provider options; kept untouched).

## Not set up yet

Loose font files are grouped into one row per family by file name (`shared/properties/fonts/looseFiles.ts`). Each
row draws each file in itself (read by the separate reading process, loaded from memory, lazily, two at a time,
at most 60 per screen; a damaged or skipped file keeps a plain "Aa" with the reason as its tip, no toast). "Set
up" is a visible button that opens Add a font with those files checked (weights and styles from their own
tables; the same files are reused, not copied); when it cannot act it is off with the reason as its tip. Other
setups show "Move to Astro fonts", `{}` and "Show in Files". The heading's explanation is its own tip.

## Rules kept

Fills, not borders; Central icons only (`{}` is the props toggle's `BracesIcon`); custom Dropdown, menu and
dialogs; errors as toasts, explanations as tips; skeleton tiles while fonts load; scroll boxes declare
`scrollbar-gutter: stable`; logical CSS for right-to-left; the editor has one (dark) theme.
