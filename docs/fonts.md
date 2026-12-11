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
- Uploads: WOFF2, WOFF, TTF and OTF, told by their bytes. Any number of files, of any size; the project's own fonts, uses and files are never capped.
  Collections are refused. No WOFF2 conversion.
- Preload, when chosen, is the regular upright face only: `preload={[{ weight: 400, style: 'normal' }]}`.

## The screen

- A header line ("3 fonts set up", the installed Astro in its tip) and a plain "Add a font". The blue primary is only
  the last button of a window ("Add font", "Make changes").
- One row per font, one card open at a time, flat sections, Advanced settings, the `{}` code view and the "not set
  up" rows: `docs/fonts-screen.md`.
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
| New CSS variable | The entry's `cssVariable`, the `cssVariable` of every `<Font>` tag, every `var(--old)` in stylesheets and `.astro` files, and a stylesheet's own `--old:` declaration: exact tokens only, never a longer name or a comment. The new name is `--` and lowercase words joined by single dashes, and is refused when the site already uses it anywhere. |
| Weights and italic (online fonts) | The entry's `weights` and `styles`. Never the last weight. |
| Files of an uploaded font | `options.variants`, new files from staged uploads; files taken out are deleted only when asked and when no other font or `@font-face` names them. |
| Replace | The whole entry, under the same CSS variable, so tags and roles stay connected. |
| Remove | The entry and its `<Font>` tags; files when asked. |
| Load it | A `<Font>` tag in a head component. |
| Use for (a font problem's fix) | The role variable's value only (`var(--font-a), sans-serif` → `var(--font-b), sans-serif`); a role read but declared nowhere gets one `:root` rule at the end of the stylesheet that reads it. A role declared in several places, or written with `calc`, several `var()`s, a comment or `!important`, is Set in code. |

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
- **Bounds:** 6 MB and 4,000 families per reply (the outside world's limit, not a cap on what is shown); a reply with
  more than 10 % odd entries is refused; every match is listed and only the rows in view are drawn; no redirects
  followed; only the allowed hosts; no cookies (safeFetch).
- **Privacy:** asked once per service, in the app's own dialog: "Searching and previews contact {provider}. It can see
  your network address and which fonts you look at. What you type stays on this computer…". Remembered for this
  person (Fontsource keeps its earlier key); until then a name can be typed by hand.
- **Not verified live:** the endpoint shapes and CDN path come from Fontsource's documentation and a stored reply
  (`test/fixtures/fonts/fontsourceCatalog.json`); the tests use a local stand-in for both hosts. Re-check them live
  when Fontsource changes its API.

## Providers

One registry, `shared/properties/fonts/fontProviderRegistry.ts`: one row per provider Astro 7.4 exports
(`astro/dist/assets/fonts/providers/index.d.ts`: adobe, bunny, fontshare, fontsource, google, googleicons, local,
npm), with its catalog, the value it needs and the keys it takes. Every other table is keyed by the same type, so a
provider without a row does not compile: the config reader and writer (`electron/project/astroConfig/configFontProviders.ts`),
the catalog loaders (`electron/project/fonts/fontOnline.ts`, `CATALOG_LOADERS`) and the marks
(`src/features/fonts/fontProviderLogos.tsx`). `test/electron/project/fonts/fontProviders.test.ts` and
`test/renderer/fonts/fontProviderLogos.test.js` hold them equal, and hold the names to the installed Astro's.

| Provider | Find a family | Written as | Sample in Add a font |
|---|---|---|---|
| Google Fonts | Fontsource's list, Google's families | `fontProviders.google()`, weights, styles, subsets | Fontsource's file |
| Fontsource | Fontsource's list | `fontProviders.fontsource()`, weights, styles, subsets | Fontsource's file |
| Bunny Fonts | `GET https://fonts.bunny.net/list` (an object keyed by family id) | `fontProviders.bunny()`, weights, styles, subsets | `fonts.bunny.net/{id}/files/{id}-{subset}-{weight}-{style}.woff2` |
| Fontshare | `GET https://api.fontshare.com/v2/fonts?offset=&limit=100`, paged while `has_more`, at most 20 pages | `fontProviders.fontshare()`, weights, styles (no subsets) | the face's file key from the list, `cdn.fontshare.com/wf/{key}.woff2` |
| Adobe Fonts | the web project's public description, `GET https://typekit.com/api/v1/json/kits/{id}/published`, after "Show its fonts" | `fontProviders.adobe({ id: '…' })`, weights, styles | none: Adobe serves a project's files only to its own sites |
| From a package | the font packages package.json lists (name, `@fontsource/…`, or keywords), families from the package's stylesheet | `fontProviders.npm()`, weights, styles, subsets, `options: { package }` | none |
| Google Icons | a fixed list of Material Symbols and Icons | `fontProviders.googleicons()`, weights | none |
| Local | the person's files | `fontProviders.local()`, `options.variants` | the files |

- **Adobe Fonts:** the web project ID (Web Projects on fonts.adobe.com) is not a secret: every page using the project
  links `use.typekit.net/<id>.css`. Stacki writes it inline as Astro takes it, never asks for an Adobe password or key,
  and reads only the project's public description. An ID written as code (`process.env.ADOBE_ID`) reads as code and is
  never rewritten. Needs the person's own published web project; not verified against a live project (the recorded
  reply follows Adobe's documented example).
- **Marks:** Google Fonts (also Google Icons), Fontsource and Fontshare wear the marks their own sites draw, vendored in
  `resources/fontProviderLogos/` with each source URL and its terms (NOTICE.md there); Bunny Fonts wears simple-icons'
  bunny.net mark. Adobe Fonts wears Central's font icon: Adobe's trademark guidelines
  (adobe.com/legal/permissions/trademarks.html) forbid Adobe logos and product icons in third-party software without a
  written licence. Package, local files and a custom provider wear Central icons.
- **From a package:** a package not in the project yet is added on the Packages screen ("Add a package…" opens it).
  Packages are read from the project only (`projectPath`, no link followed), nothing is fetched.
- **Read back:** each written entry reads back as the same provider and values (`sameDetail`) or the write is refused.
  A custom provider, extra arguments or a value written as code reads as `code`, shown and kept as written.
- **Recorded replies:** `test/fixtures/fonts/bunnyList.json` and `fontshareFonts.json` were trimmed from live replies on
  2026-12-03; tests never reach the network.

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
- Samples in Add a font for Adobe Fonts, packages and Google Icons (shown once the site has run and Astro cached them).
- Renaming the CSS variable itself; replacing a hand-written `@font-face` in place (move it first).
- WOFF2 conversion and subsetting (out of scope for version 1).
