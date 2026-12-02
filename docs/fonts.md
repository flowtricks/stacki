# Fonts

Settings > Fonts, in Desktop. The approved plan is stages 1a to 1e (and the hostile-file part of 1f) of the fonts,
site settings and packages plan (owner approval, 2026-12-01), with the owner's screen feedback of the same day.

## Layout

| Part | Where |
|---|---|
| Contract, parsers, limits, names, format sniffing | `shared/properties/fonts/` |
| astro.config's `fonts` list, read and appended to as text (never run) | `electron/project/astroConfig/configFonts.ts` |
| Scan, mismatch finder, staging, setup, undo | `electron/project/fonts/` (one `FontService`) |
| Changes to a set-up font (rename, weights, files, replace, remove, tag, role) | `fontChangePlan.ts`, `astroConfig/configFontEdit.ts`, `fontRoles.ts`, `fontHead.ts` |
| Move to Astro fonts | `fontMigrate.ts` |
| Font files read in a separate process with a watchdog | `fontReader.ts`, `fontReadProcess.ts`, `fontReadMessages.ts`, `fontReaderUtility.ts` |
| Recovery journal and "Undo the unfinished change" | `fontJournal.ts`, `fontRecovery.ts` |
| Online catalog and previews (safeFetch) | `shared/properties/fonts/fontCatalog.ts`, `fontOnline.ts` |
| A font's own files for drawing it in itself | `fontSamples.ts`, `src/features/fonts/fontFaces.ts`, `useFontSample.ts` |
| Screen and "Add a font" window | `src/features/fonts/`, behind `FontsHost` (`src/lib/fontsHost.ts`) |
| Desktop host | `electron/handlers/fontHandlers.ts`, `src/ipc/fontsBridge.ts`, `src/app/shell/DesktopFonts.tsx` |
| Style panel's font list | `src/lib/siteFonts.ts` (a lower layer; the style feature never imports the Fonts feature) |

## What the finder reports

| Code | Meaning |
|---|---|
| `tag-not-configured` | A `<Font>` tag names a variable astro.config does not set up: Astro's FontFamilyNotFound. "Set it up" opens Add a font with that variable. |
| `tag-computed` | A tag's variable is an expression: can't check. |
| `no-tag` | A configured font no tag loads. Skipped when any tag is computed. |
| `duplicate-variable` | Two entries share a variable with a different family or provider (Astro merges matching ones). |
| `file-missing` | A local font's file is not in the project. |
| `variable-undefined` | CSS reads a font variable nothing defines. Skipped when the list is code. |
| `name-not-loaded` | CSS names a family nothing loads and no computer is sure to have. Skipped when a Google stylesheet is linked or the list is code. |
| `config-code`, `config-unreadable` | The list, or the file, can't be read as data. |

"No uses found" is said, never "Unused".

The screen's "Needs attention" shows only the problems that are real and have a fix (each with one button):
`tag-not-configured` (Set it up), `no-tag` (Load it), `file-missing` (Replace), `name-not-loaded` (Add it, searching
for the name), `variable-undefined` (Choose a font, when the variable is read in a plain stylesheet), and
`duplicate-variable` (no button; fixed in code). Nothing shows when nothing needs attention.

Never flagged: CSS-wide keywords (`inherit`, `initial`, `unset`, `revert`, `revert-layer`), `var()` values, generic
families and system stacks (`-apple-system`, `system-ui`, `ui-*`, `Segoe UI`, Menlo…), a list whose first family is
loaded, a family any Google link or `@import` loads (every `family=` of the link is read), and variables set in a
template's inline style.

## Writes

- A setup is files, then astro.config, then the head component; undo runs it backwards. Each text is written
  only while it still holds what was read; a step that fails part way is put back.
- Desktop writes text through the document actors; font files are created exclusively (`wx`) and removed by
  undo only while they hold the bytes written.
- Writes are offered only for Astro 7.3 and later sevens (tested with 7.3.8 and 7.4.13), decided by the
  installed version. Anything else, a config that builds its list with code, or no config, is look-only.
- Uploads: WOFF2, WOFF, TTF and OTF, told by their bytes. 20 MB a file, 20 files and 100 MB at a time.
  Collections are refused. No WOFF2 conversion.
- Preload, when chosen, is the regular upright face only: `preload={[{ weight: 400, style: 'normal' }]}`.

## The screen

- A header line ("3 fonts set up", the installed Astro in its tip) and a plain "Add a font". The blue primary is only
  the last button of a window ("Add font", "Make changes").
- A card per font: "Aa" and the name drawn in the font itself, its weights as names ("Regular, Semibold · Italic")
  and one quiet line: where it comes from and what it is used for ("Used for headings, body text", from the role
  variables that point at it; else "Used in 6 places"). Opened: an editable sample (kept per project in this
  person's storage), weight chips 100–900 and Italic each drawn in its own weight (loaded ones filled; ones the
  provider lacks faint, when the catalog is known; a chip's tip says how often the site's styles ask for it), then
  Replace…, Rename (uploaded fonts), Use for… (point a role at it) and Remove, then the CSS variable, roles and
  every place that uses it.
- Drawing a font in itself never loads a remote stylesheet or font into the page: the host hands checked bytes —
  an uploaded font's own files; an online font's copies in Astro's cache (`.astro/fonts`,
  `node_modules/.astro/fonts`, matched by the family name inside each file); a Fontsource preview only after the
  person agreed to search — and the screen makes `FontFace`s from memory. Otherwise a plain "Aa" with the reason.

## Changes to a font already set up

Each is previewed as Review changes (every file, the code it adds and takes out, and notes) and written as one undo
step. Notes are what the change leaves alone: styles that still use a removed font, weights the site uses that a
change takes away ("Bold is used in 12 places"), files kept because something else names them.

| Change | What it writes |
|---|---|
| Rename (uploaded fonts) | The entry's `name`. Online names identify the font and stay. |
| Weights and italic (online fonts) | The entry's `weights` and `styles`. Never the last weight. |
| Files of an uploaded font | `options.variants`, new files from staged uploads; files taken out are deleted only when asked and when no other font or `@font-face` names them. |
| Replace | The whole entry, under the same CSS variable, so tags and roles stay connected. |
| Remove | The entry and its `<Font>` tags; files when asked. |
| Load it | A `<Font>` tag in a head component. |
| Use for… | The role variable's value only (`var(--font-a), sans-serif` → `var(--font-b), sans-serif`); a role read but declared nowhere gets one `:root` rule at the end of the stylesheet that reads it. A role declared in several places, or written with `calc`, several `var()`s, a comment or `!important`, is Set in code. |

Config entries are edited by splices at the parser's positions, only in a list where every entry is written out,
and read back: every other entry must read as before.

## Move to Astro fonts

Only on request, one family at a time, Astro 7.3 or later. The original stays where it is (the plan: "keeps
originals by default") and the review says it still loads.

| Older setup | Becomes |
|---|---|
| `@font-face` over project files | A local entry; files in `public/` are copied into the fonts folder (Astro's local provider reads sources), `src/` files are used where they are. |
| Google Fonts `<link>` or `@import` | A Google entry with the link's weights and italic (`ital,wght@0,400;1,700`). |
| Fontsource package import | A Fontsource entry with the imported weights (`@fontsource/inter/700.css`). |
| Tailwind JavaScript `fontFamily`, a loose font file | Shown only. |

The move also adds the `<Font>` tag and points role variables that name the family first at the new variable.

## Online search

- **Endpoint:** `GET https://api.fontsource.org/v1/fonts`, no key: a list of `{ id, family, subsets, weights, styles,
  defSubset, variable, category, license, type }`. Downloaded once and kept for a day (memory and
  `<app data>/font-catalog.json`), filtered on the person's computer, so what they type is never sent. An older list
  is offered offline with its date.
- **Preview:** `GET https://cdn.jsdelivr.net/fontsource/fonts/{id}@latest/{subset}-{weight}-{style}.woff2`, built from
  checked parts, at most 1 MB, read by the reading process before it is drawn.
- **Bounds:** 6 MB and 4,000 families; a reply with more than 10 % odd entries is refused; 60 results; no redirects
  followed; only the two hosts; no cookies (safeFetch).
- **Privacy:** asked once, in the app's own dialog: "Searching and previews contact Fontsource. It can see your network
  address and which fonts you look at. What you type stays on this computer…". Remembered for this person; until
  then a name can be typed by hand.
- **Not verified live:** the endpoint shapes and CDN path come from Fontsource's documentation and a stored reply
  (`test/fixtures/fonts/fontsourceCatalog.json`); the tests use a local stand-in for both hosts. Re-check them live
  when Fontsource changes its API.

## Hostile files and crashes

- Font tables are read in a separate process (an Electron utility process with a 256 MB heap; Node's `fork` in the
  tests), one file at a time, stopped after 4 s. A hang, crash or odd answer refuses the file as damaged.
- A change writes several files. Before the first, the recovery journal (`<app data>/font-journal/<project>/`) notes
  each file's before text, a digest of its after, and a copy of any font file it deletes; the note goes after the
  last write. A note left by a crash shows "A font change didn't finish" with "Undo the unfinished change" (puts back
  only files that still hold what the change wrote) and "Keep as it is".

## Who may do what

`panel:fonts` shows the screen (not in the client defaults). Adding a font also needs `code:edit` and
`panel:assets`; without them the screen only looks and says why. Desktop does not enforce roles; the service
takes the caller's permissions, so a host that serves others passes theirs.

## Not built yet

- Studio (1f): the screen is Desktop only.
- Bunny, Fontshare, Adobe and NPM providers; search lists Fontsource's catalog (Google families among it).
- Renaming the CSS variable itself; replacing a hand-written `@font-face` in place (move it first).
- WOFF2 conversion and subsetting (out of scope for version 1).
