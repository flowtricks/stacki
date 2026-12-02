# Fonts

Settings > Fonts, in Desktop. The approved plan is stages 1a and 1b of the fonts, site settings and packages
plan (owner approval, 2026-12-01).

## Layout

| Part | Where |
|---|---|
| Contract, parsers, limits, names, format sniffing | `shared/properties/fonts/` |
| astro.config's `fonts` list, read and appended to as text (never run) | `electron/project/astroConfig/configFonts.ts` |
| Scan, mismatch finder, file reading, staging, setup, undo | `electron/project/fonts/` (one `FontService`) |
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

## Who may do what

`panel:fonts` shows the screen (not in the client defaults). Adding a font also needs `code:edit` and
`panel:assets`; without them the screen only looks and says why. Desktop does not enforce roles; the service
takes the caller's permissions, so a host that serves others passes theirs.

## Not built yet

Online search and preview (stage 1d), replace, rename and remove (1c), moving older setups (1e), connecting a
role variable such as `--primary-family` in CSS (CSS edits wait for the document actor route), Studio (1f, the
screen is Desktop only), a recovery journal across files, and parsing uploads in a separate process.
