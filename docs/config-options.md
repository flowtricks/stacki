# Config options

Settings > Config (⌥J), in Desktop. Owner decision (2026-12-02): a screen that surfaces every `astro.config` option the
project's Astro supports, so what used to be reachable only in code (`vite: { build: { cssTarget: 'safari15.4' } }`)
is a row with a control. It writes through the site settings' engine (docs/site-settings.md) and never rewrites code.

Owner decisions (2026-12-03): a dialog is one row per option, never a sub-group, a fold of one or a row that drills
in; the site's languages are picked by name ("French · Français  fr", `Intl.DisplayNames`, a custom code checked as
BCP 47); opening code from a dialog closes the dialog first; `env.schema` and `env.validateSecrets` live on the Secrets
screen with the .env values. Config is the one home of astro.config's settings, and no setting is editable in more
than one place ([settings-duplicates.md](settings-duplicates.md), `shared/properties/settingHomes.ts`). Settings > Site
was folded in: its basics (web address, base path, ending slash) are "Site and URLs", the site's languages
"Languages", its Hosting and Add-ons rows "Hosting", and its review's address examples and "Worth a look" files are
Config's review's. Options a dedicated panel owns (`fonts`: Fonts; `redirects`: Redirects) are no row here; "Find a
setting" lists them by that panel's name and opens it. The sitemap add-on's options are Sitemap's: Config's Add-ons
row shows them read-only with "Open Sitemap".

## Layout

| Part | Where |
|---|---|
| Option catalog: types, groups, curated words, value checks, bounds | `shared/properties/configOptions/` |
| Astro's options, generated from the installed schema | `shared/properties/generated/astroConfigCatalog.ts`, by `node scripts/build/astroCatalog.mts` (`--check` says when it is stale) |
| Derivation (Zod's JSON Schema of `AstroConfigSchema`, `@name`/`@version` from `config.d.ts`) | `scripts/build/astroCatalogSource.mts` |
| Read, plan, service | `electron/project/configOptions/` (one `ConfigOptionsService`) |
| Desktop host | `electron/handlers/configOptionsHandlers.ts`, `src/ipc/configOptionsBridge.ts`, `src/app/shell/DesktopConfigOptions.tsx` |
| Screen | `src/features/configOptions/`, behind `ConfigOptionsHost` (`src/lib/configOptionsHost.ts`) |
| What each section's dialog leads with and its "More options" | `shared/properties/configOptions/configSections.ts` (in Studio's shared sources) |
| Index, dialog, results, language pickers | `ConfigSectionIndex.tsx`, `ConfigSectionDialog.tsx`, `ConfigFindResults.tsx`, `ConfigLocales.tsx` (`locales.ts`) |
| Summaries in words, the dialog's draft | `configSummary.ts`, `configDraft.ts` |
| Rows and the search | `src/ui/settingsList/` (`SettingsRow`, `SettingsReadOnly`, `SettingsChangedDot`, `settingsQuery.tsx`) |
| Hosting and Add-ons rows (own review, own undo step) | `ConfigOwnRow.tsx`, `hosting/`, `integrations/`; hosts `src/app/shell/siteHostingDesktop.tsx`, `siteIntegrationsDesktop.ts` |
| Which panel owns each setting | `shared/properties/settingHomes.ts` |
| The address preview under "Site and URLs" | `configAddress.ts` |

## The catalog

- **Astro's options** come from the Astro in `studio/node_modules` (7.4.13): every leaf of the schema, its type, its
  default, and the version that added it. A few options are taken whole because their value is code or another
  screen's (`adapter`, `integrations`, `redirects`, `fonts`, `env.schema`, `session`, `vite`, ...). The catalog test
  fails when the checked-in module differs from a fresh derivation; rerun the script after upgrading Studio's Astro.
- **Vite's options** are curated from Vite 8's types (`viteOptions.ts`): Astro passes `vite` through unchecked.
- **Curated words** (`curated*.ts`) give 86 options a label, a one-sentence tip, synonyms for search and,
  where Astro accepts more than the screen offers, a narrower type (the catalog test proves each is a subset of the
  schema). The other 18 schema options appear under **Other options** by their key, with the schema's type in the tip;
  experimental flags without words go to **Experimental**. 104 options in all; 74 editable.
- **The site settings' 16 options** name their field (`siteField`) and take its words (`site.field.*`), value parser
  (`parseFieldValue`) and planner (`plannedConfig`, with its language rules).
- **Tips:** every curated option has a tip in plain words, shown by the "?" after its label (the one `src/ui/PropTip.tsx`
  prop labels use). An uncurated option keeps the raw tip (its key and type), marked deliberate in the catalog
  (`UNCURATED_HELP_REASON`); the test holds every row to one or the other.

## Design

Owner feedback (2026-12-02) on the first version, which expanded each group inline as a dozen labelled controls: "maybe
each of these should open a popup. and also this is all still pretty busy and complex." So the screen is an index of
sections, each opened in a dialog that shows little at first.

| Part | How it looks |
|---|---|
| Header | The file chip, the Astro version chip, look-only warnings, `{}` for the whole file. |
| Find | "Find a setting" and a quiet "Changed N" toggle (`ConfigFilters.tsx`). The search is the settings lists' one search (`settingsQuery.tsx`, at most 64 characters): it matches every option's label, key (`vite.build.cssTarget`), section name or synonyms, folded ones included, and lists the matches in section order, the match marked in the label, each with its section and value in words. A result opens its section's dialog with the cluster or "More options" fold that holds it open, scrolled to the row and marked with a fading accent fill. "Changed" lists only options the config decides. Nothing matching is one quiet line. |
| Index | One row per section, thirteen small topics (owner feedback, 2026-12-03: a dialog fits one screen): Site and URLs, Languages, Hosting, Folders, Building, Server and preview, Images, Markdown and MDX, Prefetch, Security, Experimental, Vite, Other options; a button: its Central icon (one distinct icon each), its name, one line of what the config sets there in words (`configSummary.ts`: "Remote images from 2 sites · Image layout: Constrained", "Web address set in code", at most two phrases and "+N more"), or "Default"; a quiet dot when anything is set; a chevron. Rows are set apart by a hover fill only. |
| Dialog | The app's own dialog (`Popup`), 640px at most, header (icon, name with its tip, `{}` for the section's code, close), a body scrolled inside with a stable gutter, and a footer that stays put: "Open as code", "Reset section" (only when something is set plainly), the count of edits to review, Done. Escape or close drops the edits; Done sends them. Rows are the Props panel's field language at every width: label and "?" above a full-width control; only a switch sits beside its label. Options changed together (the site's languages) are a plain group heading on the same surface, never a filled card. |
| Leads with | At most five rows (`SECTION_PRIMARY_ROWS_MAX`) while the rest is folded, the settings most sites change (`configSections.ts`). Options that belong together are one row, a cluster, with a preview of what they say in words, opening into their rows: Images leads with "Remote images" (domains, address patterns) and "Layout and fit" (layout, responsive styles, fit, position). |
| More options | Everything else, folded until opened, with the count the config decides, but only when it hides at least four settings (`MORE_OPTIONS_FIELDS_MIN`; owner feedback 2026-12-03: a fold over two or three made a person click to reveal almost nothing). Fewer show inline after the leading rows. A lone option is always its plain row, never a line to open first. "Other options" (uncurated keys) has nothing to lead with and lists everything at once. Every option is reachable exactly once (`configModel.test.js`); an option the list does not name joins "More options" on its own. |
| Row | The shared settings row: plain label with a "?" after it for its explanation, cues after it, small actions (reset, "Open as code", "Open Redirects", `{}`) at the end of the label's line. |
| Value | Dropdowns and fields show the value in effect in plain words: what is written, else Astro's default (selected in a dropdown, the placeholder of a field), else "Astro decides" / "Not set". Never "Default:". |
| Changed | A small dot after the label and a reset (hover or focus) at the end of the label's line. |
| Set in code | One read-only field in the control's place: the code as written, highlighted, with `{}` (the shared CodeBraceButton) at its end to open astro.config at its lines, and where the value comes from as the field's helper line (`SITE_URL · astro.config.mjs:4`). Why it is read-only is in the "?" tip; no chip, no separate action. An empty field's placeholder is Astro's default, else an example of the form (`en`, `https://example.com`), else "Not set". Plugins, integrations and environment variable names are listed under it. |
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
parses). "Open as code" opens astro.config in the code window at the lines of the section's first written option
(or the row's own), key through value, banded: the setting trace (`src/ui/settingTrace/useOpenSetting.ts`) finds
them, and every open goes through the app's one `openFile(file, at?: CodeReveal)`. Not written, or where there is no
trace (Studio, a role without Code), it opens at the top. robots.txt's
"Set address" opens this screen with the "Site and URLs" dialog open, and "Site and URLs" previews a page's address
as the drafted settings make it (`https://example.com/docs/about/`).

## Writes

- A control in a dialog drafts its change (`configDraft.ts`); an edit back to what the config says leaves the draft,
  and a row's reset drafts Astro's default. Done sends the whole draft as one request (at most `changesMax`, 24: the
  largest section, Vite, writes 17), so one dialog is one review and one undo step. "Reset section" drafts every
  option the section sets plainly back to the default. Cancel on the review keeps the draft.
- The host plans the whole new text and the "Review changes" window shows the lines it swaps.
  Save writes the one file through the document actors, only while it holds what was read, and reads it back: each
  changed option must hold what was asked, every other catalog option must read as it did. One undo reverses it.
- Missing parents are added minimally in the file's own quoting, indentation and trailing-comma style
  (`configEdit.ts` `styleOf`); taking an option out removes only its key.
- Values are checked before anything is sent and again where they are written: paths stay inside the project
  (`textFormats.ts`), browser targets, hosts and package names have their own shapes, and nothing reaches the file
  as code. Environment values are never written (the schema is shown by name).
- A write is one file replaced atomically, so it needs no recovery journal (Fonts keeps one because it writes several
  files). An `astro.config` change restarts the preview by the existing rule (`docs/preview-restart.md`).
- Writes follow the site settings' rule: Astro 7 only, a config written as an object. An option newer than the project's
  Astro (`@version` above the installed one) is shown with "Needs Astro x" and refused (`newer-astro`).

## Who may do what

`panel:config` shows the screen; it is not in the client defaults. Any change, and the `{}` views, also need
`code:edit`. Desktop passes every permission; the screen offers only what a previewed role allows.

## Tests

`test/renderer/configOptions/configOptionsScreen.test.js` draws the screen in a hidden Electron window from a
real service read: the index (icons, summaries, dots, one line at 240px), the Images dialog (what it leads with, cluster
previews, rarer settings inline when too few to fold, label above control), two edits making one review whose request carries both,
a row's reset, "Reset section", "Open as code" at a line, Find a setting opening the right dialog at a marked row,
"Changed", set-in-code and version-gated rows, `{}`, the look-only role, no borders, the Site settings link.
`configModel.test.js` holds the sections (every option reachable once, at most five lead rows, every section within one
request), the summaries, the draft, the lines and the search; the catalog, service and real Astro build tests are under
`test/shared/properties/configOptions/` and `test/electron/project/configOptions/`.

## Not built yet

Studio (the screen is Desktop only, like Fonts; only the contract files and the sections model are
in Studio's shared sources), one chip editor for image domains and address patterns together (patterns are objects the
planner does not write yet, so "Remote images" opens into the domains chips and the patterns as code), resolving a
value set in code to what it evaluates to (a shared static resolver is planned with Site settings' open-as-code work), editing code in place inside a row (rows show code read-only; the whole-file `{}` view edits), object-shaped
options other than prefetch (CSP policies, image remote patterns, session drivers stay code), and Astro majors other
than 7 (look-only).
