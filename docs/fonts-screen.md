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

One card, one surface (owner's review of 2026-12-03): the header is the top of the card and the details continue
under it on the same fill, with no gap, no second background and no card inside the card. Opening grows the
details out of the header and closing shrinks them back (one grid track, 200 ms; `card/cardMotion.ts`), so the
cards below slide instead of jumping; an opened card keeps its fill while its header is hovered. There is no sample
text or size slider anywhere on the screen (a guard test, `test/renderer/fonts/noSampleText.test.js`, keeps
pangrams out of the source).

The card shows the four fields a designer needs first, drawn as the Props panel draws fields (`.props-field`: the
label with its kind icon and "?" above, a full-width filled control below, the app's one input focus):

| Field | Control | Why |
|---|---|---|
| Name, Variable | Text fields edited in place; Enter or leaving checks the name (`shared/properties/fonts/fontRename.ts`), a refused one is a toast, an accepted one opens Review changes. The variable is drawn highlighted at rest. An online font's name is read-only. | No "Name and variable" heading: the labels say it. |
| Weights | Multi-select (`src/ui/DropdownMulti.tsx`) of only the weights the font comes in; the closed field says "Regular, Medium" or "4 weights". Toggles collect while the menu is open; closing opens Review changes once. The last weight stays, its tip says why. A variable range shows its span ("Light to Bold") and is changed in the code view. | Chips plus a summary line did not scan. |
| Styles | Multi-select of Normal and Italic (only those the font has). Normal always loads for an online font. | Same. |
| Provider | Dropdown with each provider's mark (`src/features/fonts/fontProviderLogos.tsx` in the `src/ui/ProviderLogo.tsx` tile) and name, the config call (`fontProviders.adobe({ id: '…' })`) as a code line under it; every provider Astro has is offered and opens Replace on that provider for the same family; a custom provider is shown and left alone. | Where a font comes from is a first question. |

Then: **Used in N places** (closed to the count; open, one row per file with its icon, name and plain kind, a row
opens the file at its first use; the list grows as it is scrolled, `card/growingSlice.ts`, 12 files a step, every
file reachable, no "Show more" button), **Advanced** (closed), and the actions ("Replace…" visible; `⋯` holds Copy variable
and Remove). Which roles a font fills is not repeated in the card: the header's chips name them, the CSS that points
a role at the font is one of its uses, and roles are set in the Variables panel.

A disclosure exists only over four fields or more, or rare and risky ones (`DISCLOSURE_FIELDS_MIN`,
`advanced/advancedGroups.ts`); smaller groups are shown in place.

## `{}` code view

The `{}` on a row switches that card between controls and its astro.config entry, exactly as written, in the
highlighted editor. With change rights it is editable: "Review changes" sends an `entry-code` change that is
written only when it reads back as a plain entry of the same font, every other entry unchanged (one undo step,
recovery journal). The controls stay mounted underneath, so switching back keeps what was open, typed or drafted.
Leaving with unreviewed edits asks first. "Not set up" rows show their `@font-face`, link or import read-only.

## Advanced settings

Only keys the provider takes in the installed Astro (7.4.13's `FontFamilySchema`); each tip says what a setting
does and "Astro 7.x reads this setting" (the field's "?"). Opened, Advanced is part of the card's one surface: the
Fallbacks field first, then the other settings as plain fields, related ones set apart from the next by a little more
space, with no group headings (the owner's review: they repeated the fields' own labels). Each field's label line ends
with its own changed indicator (a dot, purple for code) and its undo, as Props fields do: one Review changes, one undo
step. On/off settings use the Props panel's On | Off control (`src/ui/SegSwitch.tsx`), stacked like every field.
Disclosures' chevrons line up with the fields' left edge.

Advanced offers only what the font supports (`shared/properties/fonts/fontCapabilities.ts`, read by the host from the
font's own files in the reading process and from the provider lists the person agreed to): character sets the family
ships; Unicode presets its characters (or character sets) cover; its own variable axes with their real ranges and
defaults, Fontsource's description for a variable Google or Bunny family; the OpenType features its files contain.
Variable axes, Variation settings and Stretch are left out for a font known to have no axes (no width axis for
Stretch). What cannot be checked (offline, no file, a provider with no list) keeps every choice, with one muted
"Couldn't check what this font supports." at the top of the section. A value the config writes that the font lacks is
never hidden: it gets a warning row (its tip says it has no effect) and a one-click remove. Every other edit is one key of one entry. A value written as code shows "Set in code"
and is never rewritten or reset; `{}` is the way to it.

| Group | Built | Control |
|---|---|---|
| Fallbacks | fallbacks | Rows drawn in their own font: drag to reorder (the shared insertion line shows where; the grip lifts a row for the arrow keys, ReorderGrip.tsx), × to remove; one searchable dropdown of generic families and system fonts, plus "Another font name…". |
| Loading | optimizedFallbacks, display | Switch at the end of its name line (default on); dropdown with a plain-words line under each value. |
| Languages and files | subsets, formats, unicodeRange | Multi-selects with plain-words tips (latin: English and most Western European languages); formats limited to what the provider serves; a multi-select of common ranges plus the raw field (its problem as a tip) and a readable character count. |
| Variable font axes | variableAxis (Google) | One row per axis: friendly name, tag as code, lowest and highest as number fields, ×; "Add an axis" dropdown with the registered axes and "Custom axis…". |
| OpenType features | featureSettings, variationSettings | One searchable multi-select grouped as Ligatures, Spacing, Capitals, Numbers and Alternates, each row its plain name and tag as code; checked means on as readers see it. "Add custom" for raw tags; variations as rows of number fields. |
| Width | stretch | Dropdown of keywords; a written percentage is kept as its own choice. |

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
