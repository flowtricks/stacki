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
| Preview | One line, typed straight into the font, plus a size slider. Text and size are kept per project and shared by all cards and the "not set up" rows. | One field, not a field and a copy; the same words compare fonts. |
| Weights and styles | Chips in their own weight (on: accent fill). Italic is a switch row. A variable range (`"300 700"`) is shown on and locked, with a tip. | A chip would replace the range with single weights. |
| Used for | "Use for…" dropdown, the CSS variable as a copyable code chip, role variables behind "+N more". | The owner's card wrapped eight yellow variables. |
| Where it is used | Closed: "Used in 24 places". Open: grouped by file, line numbers as buttons that open the file; a page of 8 files with "Show more"; a scroll box with a stable gutter. | Twenty usage lines were most of the card's height. |
| Advanced | Closed. See below. | Few people need it; it must not cost the rest height. |
| Actions | "Replace…" visible; `⋯` holds Rename (uploaded fonts), Copy variable and Remove (red, last). | A red button in the main flow invited accidents; Remove still goes through Review changes. |

## `{}` code view

The `{}` on a row switches that card between controls and its astro.config entry, exactly as written, in the
highlighted editor. With change rights it is editable: "Review changes" sends an `entry-code` change that is
written only when it reads back as a plain entry of the same font, every other entry unchanged (one undo step,
recovery journal). The controls stay mounted underneath, so switching back keeps what was open, typed or drafted.
Leaving with unreviewed edits asks first. "Not set up" rows show their `@font-face`, link or import read-only.

## Advanced settings

Only keys the provider takes in the installed Astro (7.4.13's `FontFamilySchema`); each row's tip says what it
does and "Astro 7.x reads this setting". Every edit is one key of one entry through Review changes and one undo
step. A value written as code shows "Set in code" and is never rewritten; `{}` is the way to it. A written value
has a reset button that takes the key out (Astro's default applies).

| Built | Control |
|---|---|
| fallbacks | Ordered rows: up, down, remove; add a generic from a dropdown or type a name (checked, each once). |
| optimizedFallbacks | Switch (default on). |
| display | Dropdown: Default (swap), swap, block, fallback, optional, auto. |
| subsets | Toggle chips from the catalog's list when known (else the common ones); never empty. Remote providers only. |
| formats | Toggle chips woff2, woff, otf, ttf, eot; never empty. Remote providers only. |
| variableAxis (Google) | Rows of tag, lowest, highest; low above high, a bad tag or a duplicate disables Review with the reason in its tip. |
| unicodeRange | Text, checked as typed. |
| featureSettings, variationSettings | Rows of four-letter tag and number. |
| stretch | Dropdown of keywords; a written percentage is kept as its own choice. |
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
