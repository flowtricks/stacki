# Code formatting

Code formatting is a built-in Stacki feature, not an app or an extension: an app adds files to `.stacki/apps`, and a
formatter must add nothing there. (Owner decision on the community thread proposing a marketplace formatter app with
an SDK hook: rejected.) Stacki never bundles a formatter. It runs the one the project already installed, with the
project's own configuration, plugins and version, so a file formatted in Stacki is byte for byte what the project's
own `prettier --write`, `biome format` or `vp fmt` would write.

## What a person sees

- **New project.** The Astro and Lumos wizards have a Formatter field beside Package manager: Prettier (the default),
  Biome, Vite+ or No formatter, each with its logo. A designer who does not know the choices gets Prettier.
- **Files editor.** A Format button in the open file's header, and Shift+Option+F (Shift+Alt+F on Windows and Linux).
  The button is disabled, with a tooltip saying why, when the file's type is not one the project's formatter formats,
  when the project has no formatter, or when the formatter is not installed.
- **Every code editor.** The same shortcut formats the Code panel, the code windows, the Style panel's CSS area and the
  canvas's code popups (frontmatter, scripts, expressions): one service, no surface with logic of its own.
- **Settings > Editor > Code** (this project): Formatter (From this project / Prettier / Biome / Vite+ / No formatter)
  and Format on save (off by default). It is the setting's only home.
- **Indentation.** Every editor's tab width and indent unit come from the project's formatter configuration where it
  says so (`tabWidth`, `useTabs`, Biome's `indentWidth`/`indentStyle`, `.editorconfig`).

A failure is a toast, never a paragraph. A save is never blocked or failed by formatting: format on save that fails
says so in a toast and saves the text as typed.

## Formatting is never a side effect

Canvas and visual edits never reformat code the person did not touch. Formatting runs only on an explicit Format, the
shortcut, or Format on save of the file being saved. Code Stacki writes itself keeps following the indentation of the
file it writes into (`shared/core/indent.ts`, `indentUnitBelow`), which is the project's style wherever the file
already has one; Stacki never runs the formatter over a whole file it edits.

## The registry (`shared/properties/formatting/formatterRegistry.ts`)

One table, `FORMATTERS`, keyed by `FormatterId`, is the only place a formatter is described. Adding one (dprint,
deno fmt, a future Oxfmt release) is a new entry, a logo slug and its strings; nothing else in Stacki changes. An
entry says:

| Field | Meaning |
|---|---|
| `label`, `logo` | The name and brand mark shown in rows and the closed field (`src/ui/brandLogos/`). |
| `status` | `available`, or `hidden` for an entry whose CLI is not yet verified: kept in the table, never shown. |
| `runners` | Packages that can run it, in order of preference, each with its bin and its stdin arguments. |
| `extensions` | The file types it formats. Prettier's `.astro` needs `prettier-plugin-astro` installed (`pluginExtensions`). |
| `configFiles`, `packageJsonKey`, `packages` | What detection looks for. |
| `defaults` | Its own defaults for tab width, tabs and line width, used where the config says nothing. |
| `scaffold` | What a new project created with it gets: devDependencies and one config file. |

Shipped entries:

| Id | Runs | Stdin call | Config it reads |
|---|---|---|---|
| `prettier` | `prettier` | `prettier --stdin-filepath <file>` | `.prettierrc*`, `prettier.config.*`, `package.json` `prettier`, `.editorconfig` |
| `biome` | `@biomejs/biome` | `biome format --stdin-file-path=<file>` | `biome.json`, `biome.jsonc`, `.biome.json(c)` |
| `vite-plus` | `vite-plus` (`vp fmt`), else `oxfmt` | `vp fmt --stdin-filepath=<file>` / `oxfmt --stdin-filepath=<file>` | `vite.config.*` `fmt` block, `.oxfmtrc.json(c)`, `oxfmt.config.(m)ts` |

Vite+ was verified against its documentation and source: `vp fmt` "formats code with Oxfmt", reads its options from
the `fmt` block of the root `vite.config.ts` (https://viteplus.dev/guide/fmt), and accepts `--stdin-filepath` with no
banner on stdout since voidzero-dev/vite-plus#1619 (merged 19 May 2026; `vite-plus@1.9.0` is the current `latest`). In the package source, `vp fmt --help` lists `--stdin-filepath=PATH` (crates/vp_cli_snapshots, command_fmt_help) and the `vp` bin is a Node ES module (packages/cli/bin/vp), so it runs under the resolved Node like the others.
Oxfmt's own flags are at https://oxc.rs/docs/guide/usage/formatter/cli.html. Oxfmt does not format `.astro`, so the
Format button is disabled on Astro files in a Vite+ project, with a tooltip saying so.

## Detection order (`formatterDetection.ts`, pure)

Main reads the facts (the project root's names, `package.json`, the small config files) within bounds and hands them to
one pure function, so every form is unit-tested without a disk:

1. A supported formatter's own configuration, in registry order: Prettier (any `.prettierrc*`, `prettier.config.*`, or
   the `prettier` key of `package.json`), Biome (`biome.json`, `biome.jsonc`, `.biome.json`, `.biome.jsonc`), Vite+
   (`vite.config.*` that imports `vite-plus`, `.oxfmtrc.json`, `.oxfmtrc.jsonc`, `oxfmt.config.ts`, `oxfmt.config.mts`).
2. A formatter Stacki does not run: `dprint.json`, `.dprint.json`, `dprint.jsonc`, `.dprint.jsonc`, a `deno.json(c)`
   with an `fmt` block. The project's formatter is then named in the Settings row and Stacki formats nothing, rather
   than reformatting a dprint project with Prettier.
3. A supported formatter in `devDependencies` or `dependencies` (`prettier`, `@biomejs/biome`, `vite-plus`, `oxfmt`).
4. Nothing: the Settings choice applies. Its default, From this project, then means Prettier when the project has it
   installed, else no formatter.

`.editorconfig` is never a formatter; it is read for indentation (root `[*]` section: `indent_style`, `indent_size`,
`tab_width`, `max_line_length`) beneath whatever the formatter's own config says. JavaScript configs are never run to
read them: their indentation falls back to `.editorconfig`, then the formatter's defaults.

The per-project choice lives in `.stacki/formatting.json` (`shared/properties/formatting/formattingSetting.ts`,
metadata kind `formatting`): `{ "version": 1, "formatter"?: "project" | "prettier" | "biome" | "vite-plus" | "none",
"formatOnSave"?: boolean }`. Absent means From this project and off. Reading never writes; the first change creates it.

## Where the formatter runs, and its bounds

Desktop runs it in main (`electron/project/formatting/`), the way the project's own dev server already runs: the
package's own bin entry (read from its `package.json`, never the `.bin` shim) under the resolved Node, with the
project as working directory, the text on stdin and the formatted text on stdout. Nothing is written by the
formatter: Stacki applies the answer as an edit. Each run is bounded (`FORMAT_LIMITS`, `shared/ipc/formatting.ts`):

| Bound | Value | When reached |
|---|---|---|
| Input | none | A file is never refused for its size (AGENTS.md rule 11); the bounds below grow with it. |
| Time | 10 s + 1 s per 64 Ki characters | The process tree is killed (`timeout`): a guard on a hung outside process, not on the file. |
| Output | 4 MiB or 8 bytes per character sent, whichever is more; 16 KiB of stderr kept | Killed (`output-too-large`): a runaway guard; stderr is cut to its tail. |
| Concurrent runs | 2 per project | A third waits its turn; at most 8 wait, past that `busy`. |
| Config files read | 64 KiB each, 256 root names | Larger files are not read for style; detection still sees their names. |

The answer is parsed at the boundary: stdout must be UTF-8 text without NUL, within the bound, and non-empty when the
input was not; a formatter that answers anything else is `output-invalid`. Exit codes other than 0 are `failed` with
the formatter's own first line of stderr (shown in the toast).

Running the project's installed formatter runs code from the project's `node_modules`, as the dev server already does
for every project opened in Stacki. Code intelligence deliberately runs none of the project; formatting cannot, since
the point is to use the project's own formatter and plugins.

## The shared service

`src/ui/codeFormat/` is the one renderer surface:

- `formatCode(request)` → `Result<string, FormatFailure>`: wraps a fragment (CSS rules, a frontmatter script, an
  expression) so the formatter sees a whole file, calls the host's bridge, unwraps. Every editor calls this.
- `formatEditChanges(before, after)` (pure): the changes that turn one text into the other, one per run of differing
  lines, so unchanged lines are untouched and the caret and scroll map through.
- `formatInEditor(view, …)`: dispatches those changes as ONE transaction in the editor's history (one Undo), and tells
  `CodeEditor` the exact formatted source so its tab view (`codeIndentView.ts`) does not re-indent the answer. Undo and
  Redo of a format give back the exact bytes from before and after.
- `useProjectFormatting()`: the project's resolved formatter, setting and code style (`format:info`), read once per
  project and again after the setting changes or a config file changes.

The host is `src/ipc/codeFormatBridge.ts` (`format:text`, `format:info`). Studio does not vendor it (see Studio).

## Studio

Studio cannot run the project's `node_modules`: it edits through a Worker with no process to spawn. The alternative,
an in-browser formatter loaded on demand, does not fit the release budget. Measured from `prettier@3.9.9` in this
repository: `standalone.mjs` 82,490 bytes + the parsers a site needs (`babel` 318,232, `estree` 212,021, `html`
168,771, `markdown` 293,209, `postcss` 159,749, `typescript` 901,158) = **2,135,630 bytes**, before
`prettier-plugin-astro` and its compiler. Studio's budget is 31,000,000 bytes and was last measured at 30,925,758:
**74,242 bytes** of room. It would also format with Stacki's copy instead of the project's version and plugins.

So Studio and the static demo show the Format button disabled, with a tooltip that formatting runs in the Stacki app.
The shared editors keep their Format wiring; Studio maps the service, the project store and the words
(`src/ui/codeFormat/formatCode.ts`, `projectFormatting.ts`, `formatMessages.ts`, `astroSupport.tsx`) to its own small
modules in `studio/src/features/formatting/`, vendors only the channel list (`shared/ipc/formattingChannels.ts`,
`shared/properties/formatting/formattingTypes.ts`), never the reply parsers, detection or style readers, and its
catalog bundle leaves Desktop's `formatting` namespace out (`DESKTOP_ONLY_NAMESPACES`, `studio/scripts/catalogBundle.ts`);
its two words are `studio.format.action` and `studio.format.unavailable`. Measured with `buildRelease` after the change:
**30,976,670 bytes and 2,858 files**, inside the 31,000,000-byte and 2,950-file targets (23,330 bytes of room). No budget
change is requested.

## Astro files

`.astro` is the main file type of every Stacki project. Prettier formats it only through `prettier-plugin-astro`,
registered in the project's own config as the plugin's README recommends: `plugins: ['prettier-plugin-astro']` and an
`overrides` entry `{ files: '*.astro', options: { parser: 'astro' } }`. Prettier resolves the plugin from the project's
node_modules through that config; Stacki passes no `--plugin` flag (`shared/properties/formatting/prettierAstro.ts`).

- `format:info` says `prettierAstro`: `ready`, `not-installed` or `not-configured`. `.astro` is offered only when ready.
- Otherwise Format on an `.astro` file stays enabled-looking: its menu, and the shortcut's toast, hold **Add Astro support
  to Prettier** (`format:addAstroSupport`, `electron/project/formatting/prettierAstroSetup.ts`). It installs the plugin as
  a dev dependency with the project's package manager through the one safe installer (scripts blocked, everything put
  back on failure), then registers it in the config's own form: a JSON `.prettierrc*` or the package.json `prettier`
  key is edited in place with its indentation; no config at all gets the recommended `.prettierrc`; a config written as
  code, YAML or TOML is never rewritten, and its lines are shown in the app's own dialog to copy. Then it formats.
- Biome formats the HTML, CSS and JavaScript parts of `.astro` files; full support is experimental and opt-in in the
  project's own `biome.json` (`html.experimentalFullSupportEnabled`, `html.formatter.enabled`,
  https://biomejs.dev/internals/language-support/). Oxfmt (Vite+) does not format `.astro`: the tooltip says so.

## Creating a project

`project:createAstro` and `project:createStarter` take `formatter` (`CreateFormatter`, default `prettier`). Before the
install, so the lockfile and the first commit include it, `writeFormatterScaffold` (`electron/project/formatting/`)
adds the registry entry's devDependencies to `package.json` (never changing one already there) and writes its config
file only when the project has no configuration for that formatter yet (a Lumos starter that ships its own keeps it):

- Prettier: `prettier`, `prettier-plugin-astro`, and `.prettierrc` with the Astro plugin and its parser override.
- Biome: `@biomejs/biome`, and `biome.json` with the formatter on.
- Vite+: `vite-plus` only. Its `fmt` defaults apply; the project's bundler, dev server and test runner are untouched
  (no `vite.config.ts` is written, since an Astro site configures Vite in `astro.config`).
- No formatter: nothing.

`create-stacki` installs Studio into an existing project and creates no site, so it has no formatter choice.

## Logos

The rows and the closed field draw the registry entry's mark through the app's one brand-logo system
(`src/ui/brandLogos/BrandLogo.tsx`), where the package-manager and package marks live: Prettier and Biome are the
vendored simple-icons 16.37.0 marks (CC0, `resources/brandLogos/NOTICE.md`); Vite+ uses the vendored Vite mark, the
mark VoidZero publishes for the Vite family (simple-icons, CC0). No formatter uses Central's `block` icon. A test
holds every registry entry to a logo.
