# Config options

Settings > Config (⌥J), in Desktop. Owner decision (2026-12-02): a screen that surfaces every `astro.config` option the
project's Astro supports, so what used to be reachable only in code (`vite: { build: { cssTarget: 'safari15.4' } }`)
is a row with a control. It writes through the same engine and rules as Site settings and never rewrites code.

## Layout

| Part | Where |
|---|---|
| Option catalog: types, groups, curated words, value checks, bounds | `shared/properties/configOptions/` |
| Astro's options, generated from the installed schema | `shared/properties/generated/astroConfigCatalog.ts`, by `node scripts/build/astroCatalog.mts` (`--check` says when it is stale) |
| Derivation (Zod's JSON Schema of `AstroConfigSchema`, `@name`/`@version` from `config.d.ts`) | `scripts/build/astroCatalogSource.mts` |
| Read, plan, service | `electron/project/configOptions/` (one `ConfigOptionsService`) |
| Desktop host | `electron/handlers/configOptionsHandlers.ts`, `src/ipc/configOptionsBridge.ts`, `src/app/shell/DesktopConfigOptions.tsx` |
| Screen | `src/features/configOptions/`, behind `ConfigOptionsHost` (`src/lib/configOptionsHost.ts`) |
| Rows, groups and the search | `src/ui/settingsList/` (shared with Site settings: `SettingsGroup`, `SettingsRow`, `SettingsReadOnly`, `SettingsChangedDot`, `settingsQuery.tsx`) |
| Folds remembered per project | `src/features/configOptions/configFolds.ts` (`stacki.config.openGroups`; Site settings keeps its own `stacki.site.openGroups`) |

## The catalog

- **Astro's options** come from the Astro in `studio/node_modules` (7.4.13): every leaf of the schema, its type, its
  default, and the version that added it. A few options are taken whole because their value is code or another
  screen's (`adapter`, `integrations`, `redirects`, `fonts`, `env.schema`, `session`, `vite`, ...). The catalog test
  fails when the checked-in module differs from a fresh derivation; rerun the script after upgrading Studio's Astro.
- **Vite's options** are curated from Vite 8's types (`viteOptions.ts`): Astro passes `vite` through unchecked.
- **Curated words** (`curated*.ts`) give 86 options a label, a one-sentence tip, synonyms for search and,
  where Astro accepts more than the screen offers, a narrower type (the catalog test proves each is a subset of the
  schema). The other 18 schema options appear under **More options** by their key, with the schema's type in the tip;
  experimental flags without words go to **Experimental**. 104 options in all; 74 editable.
- **Site settings' 16 options** are the same rows here: each names its Site settings field (`siteField`) and takes
  that screen's words (`site.field.*`), value parser (`parseFieldValue`) and planner (`plannedConfig`, with its
  language rules), so the two screens cannot disagree.

## Design

The screen follows Site settings' second design pass ([site-settings-screen.md](site-settings-screen.md)), on the
same shared components, so the two read as one product:

| Part | How it looks |
|---|---|
| Header | The file chip, the Astro version chip, look-only warnings, `{}` for the whole file. |
| Find | "Search options" and a quiet "Changed N" toggle (`ConfigFilters.tsx`). The search is the settings lists' one search (`settingsQuery.tsx`, at most 64 characters): it matches an option's label, key (`vite.build.cssTarget`), group name or synonyms, marks the match in the label, opens every folded group that holds one and leaves out groups without one. "Changed" leaves only options the config decides (value, code, or written another way). Nothing matching is one quiet line. |
| Groups | Small-caps headings set apart by whitespace: no card, fill or border. One distinct Central icon per heading (globe, box, server, image, markdown, bubble-text, gauge, lock, variables, sparkle, code, more), the count of options the config decides, a chevron fold, and `{}` (the group's code) at the end. Site and URLs and Build and output start open; every other group (Experimental, Vite and More options among them) starts folded. Folds are remembered per project in this viewer's local storage. While searching or filtering, groups with a match are open and do not fold. |
| Row | Plain label, no icon; its explanation is the label's tip. Narrow: the control under the label at full width, every control sharing one left edge and width; a switch sits beside its label. From 560px: two aligned columns, a 280px control column. Cues after the label; small actions (reset, "Open as code", "Open Redirects", `{}`) at the end of the label's line. |
| Value | Dropdowns and fields show the value in effect in plain words: what is written, else Astro's default (selected in a dropdown, the placeholder of a field), else "Astro decides" / "Not set". Never "Default:". |
| Changed | A small dot after the label and a reset (hover or focus) at the end of the label's line. |
| Set in code | A "Set in code" (or "Written another way") cue with its reason as the tip, the code as written read-only in the control's place (`SettingsReadOnly`), and "Open as code". Plugins, integrations and environment variable names are listed under it. |
| Version gate | "Needs Astro x" as a cue after the label; the control is disabled. |

## States and controls

Each option is **not set** (Astro's default is the value in effect, nothing marked), **set plainly** (editable,
marked changed, with a quiet "Use Astro's default"), **set in code** (an expression, import, call or spread: shown as
written, read-only, "Open as code"), or **written another way** (plain, but not a shape the screen offers, such as
`server.allowedHosts: true`). Controls by type: switch, custom dropdown, text or number field, chips (with
suggestions for browser targets; one item of a text-or-list option is written as text), key/value rows, and the
prefetch pair (two dropdowns, one under the other). Options another screen owns link there (Redirects, Packages);
plugins, integrations and environment variable names are listed by name only. Every row and group has a `{}` view of
its exact code; the top `{}` opens the whole file (saved only over the text it opened, and only text that still
parses). Site settings' "All config options" opens this screen at Site and URLs, unfolding it if the person folded it.

## Writes

- A control proposes; the host plans the whole new text and the "Review changes" window shows the lines it swaps.
  Save writes the one file through the document actors, only while it holds what was read, and reads it back: each
  changed option must hold what was asked, every other catalog option must read as it did. One undo reverses it.
- Missing parents are added minimally in the file's own quoting, indentation and trailing-comma style
  (`configEdit.ts` `styleOf`); taking an option out removes only its key.
- Values are checked before anything is sent and again where they are written: paths stay inside the project
  (`textFormats.ts`), browser targets, hosts and package names have their own shapes, and nothing reaches the file
  as code. Environment values are never written (the schema is shown by name).
- A write is one file replaced atomically, so it needs no recovery journal (Fonts keeps one because it writes several
  files). An `astro.config` change restarts the preview by the existing rule (`docs/preview-restart.md`).
- Writes follow Site settings' rule: Astro 7 only, a config written as an object. An option newer than the project's
  Astro (`@version` above the installed one) is shown with "Needs Astro x" and refused (`newer-astro`).

## Who may do what

`panel:config` shows the screen; it is not in the client defaults. Any change, and the `{}` views, also need
`code:edit`. Desktop passes every permission; the screen offers only what a previewed role allows.

## Tests

`test/renderer/configOptions/configOptionsScreen.test.js` draws the screen in a hidden Electron window from a
real service read (layout at 380px and 720px, icons, folds, search, Changed, set-in-code rows, `{}`, review, the
Site settings link); `configModel.test.js` holds the folds parser and the search; the catalog, service and real
Astro build tests are under `test/shared/properties/configOptions/` and `test/electron/project/configOptions/`.

## Not built yet

Studio (the screen is Desktop only, like Site settings and Fonts; only the contract files are in Studio's shared
sources), editing code in place inside a row (rows show code read-only; the whole-file `{}` view edits), object-shaped
options other than prefetch (CSP policies, image remote patterns, session drivers stay code), and Astro majors other
than 7 (look-only).
