# Code formatting

Code formatting is a built-in Stacki feature, not an app or an extension: an app adds files to `.stacki/apps`, and a
formatter must add nothing there. (Owner decision on the community thread proposing a marketplace formatter app with
an SDK hook: rejected.) Stacki never bundles a formatter. It runs the one the project already installed, with the
project's own configuration, plugins and version, so a file formatted in Stacki is what the project's own
`prettier --write`, `biome format` or `vp fmt` would write.

The base is Sylvain Druaux's Format (PR #128, `feat(code): format code with the project's own Prettier`): the Files
editor's Format button, Shift+Option+F read from the physical key, Format in the code editors' right-click menu, the
answer applied as one undoable edit of the changed lines (`CodeEditorHandle.applyFormatted`, `lineChanges`), Format
on save as an app preference, and the `code:format` channel with the project's Prettier in a utility process
(`electron/lib/codeFormat/`, docs/contracts.md "Code intelligence"). This page covers what is built on it: which
formatter a project uses, the other formatters, new projects, Astro files, and the other code editors.

## What a person sees

- **New project.** The Astro and Lumos wizards have a Formatter field beside Package manager: Prettier (the default),
  Biome, Vite+ or No formatter, each with its logo. A designer who does not know the choices gets Prettier.
- **Files editor and Code panel.** Sylvain's Format button, shortcut and right-click Format, now with whichever
  formatter the project uses.
- **Other code editors.** The same shortcut formats the code windows (a whole file, or a page's frontmatter, script or
  style), the Style panel's CSS area and the canvas's code popups of several lines (`src/ui/codeFormat/fieldFormat.ts`),
  through the same channel, notices and line diff.
- **Settings > Editor > Code.** Format on save (Sylvain's app preference, on by default) and, for the open project,
  Formatter: From this project (naming what it found) / Prettier / Biome / Vite+ / No formatter, each with its logo,
  "Not installed in this project" under one the project lacks. The Formatter choice's only home.
- **Indentation.** Every editor's tab width comes from the project's formatter config where it says so (`tabWidth`,
  Biome's `indentWidth`, `.editorconfig`), else Stacki's two columns (`src/ui/codeFormat/codeTabWidth.ts`).

A failure is a toast, never a paragraph. A save is never blocked or failed by formatting (Sylvain's save path).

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
| `extensions` | The file types it formats. Prettier's `.astro` comes from its plugin (`pluginExtensions`, "Astro files"). |
| `configFiles`, `packageJsonKey`, `packages` | What detection looks for. |
| `defaults` | Its own defaults for tab width, tabs and line width, used where the config says nothing. |
| `scaffold` | What a new project created with it gets: devDependencies and one config file. |

Shipped entries:

| Id | Runs | How | Config it reads |
|---|---|---|---|
| `prettier` | `prettier` | Prettier's API in the utility process (Sylvain's `projectPrettier.ts`) | `.prettierrc*`, `prettier.config.*`, `package.json` `prettier`, `.editorconfig` |
| `biome` | `@biomejs/biome` | `biome format --stdin-file-path=<file>` | `biome.json`, `biome.jsonc`, `.biome.json(c)` |
| `vite-plus` | `vite-plus` (`vp fmt`), else `oxfmt` | `vp fmt --stdin-filepath=<file>` / `oxfmt --stdin-filepath=<file>` | `vite.config.*` `fmt` block, `.oxfmtrc.json(c)`, `oxfmt.config.(m)ts` |

Vite+ was verified against its documentation and source: `vp fmt` "formats code with Oxfmt", reads its options from
the `fmt` block of the root `vite.config.ts` (https://viteplus.dev/guide/fmt), and accepts `--stdin-filepath` with no
banner on stdout since voidzero-dev/vite-plus#1619 (merged 19 May 2026; `vite-plus@1.9.0` is the current `latest`). In
the package source, `vp fmt --help` lists `--stdin-filepath=PATH` (crates/vp_cli_snapshots, command_fmt_help) and the
`vp` bin is a Node ES module (packages/cli/bin/vp), so it runs under the resolved Node. Oxfmt's flags are at
https://oxc.rs/docs/guide/usage/formatter/cli.html. Oxfmt does not format `.astro`: Format says so.

## Detection order (`formatterDetection.ts`, pure)

Main reads the facts (the root's config file names, `package.json`, the small config files) and hands them to one pure
function, so every form is unit-tested without a disk:

1. A supported formatter's own configuration, in registry order: Prettier (any `.prettierrc*`, `prettier.config.*`, or
   the `prettier` key of `package.json`), Biome (`biome.json`, `biome.jsonc`, `.biome.json`, `.biome.jsonc`), Vite+
   (`vite.config.*` that imports `vite-plus`, `.oxfmtrc.json`, `.oxfmtrc.jsonc`, `oxfmt.config.ts`, `oxfmt.config.mts`).
2. A formatter Stacki does not run: `dprint.json`, `.dprint.json`, `dprint.jsonc`, `.dprint.jsonc`, a `deno.json(c)`
   with an `fmt` block. Format then says the project uses it, rather than reformatting a dprint project with Prettier.
3. A supported formatter in `devDependencies` or `dependencies` (`prettier`, `@biomejs/biome`, `vite-plus`, `oxfmt`).
4. Nothing: From this project then means Prettier when the project has it installed, else Sylvain's hint to add it.

`.editorconfig` is never a formatter; it is read for indentation (root `[*]` section) beneath what the formatter's own
config says. JavaScript configs are never run to read them: their indentation falls back to `.editorconfig`, then the
formatter's defaults.

The per-project choice lives in `.stacki/formatting.json` (`shared/properties/formatting/formattingSetting.ts`,
metadata kind `formatting`): `{ "version": 1, "formatter"?: "project" | "prettier" | "biome" | "vite-plus" | "none" }`.
Absent means From this project. Reading never writes; the first change creates it. Format on save is not in it: it is
the person's app preference (Sylvain's `formatOnSave`).

## How `code:format` picks the formatter

Sylvain's `code:format` handler (`electron/handlers/codeIntelHandlers.ts`) now asks `routeCodeFormat`
(`electron/project/formatting/formatService.ts`) first:

| The project | `code:format` |
|---|---|
| Prettier (chosen or found) | Sylvain's utility process, unchanged; an `.astro` file without the Astro plugin answers `needs-astro-plugin` |
| Biome or Vite+ | The package's own bin entry under the resolved Node, text on stdin (`formatRunner.ts`), answered as `formatted`, `unchanged`, `unsupported` or `failed` |
| No formatter chosen | `off` |
| A chosen or found formatter that is not installed | `not-installed` (its name) |
| dprint or deno fmt | `other-formatter` (its name) |
| Nothing at all | `no-prettier` (Sylvain's hint) |

The command-line runs are bounded without capping the person's file (AGENTS.md rule 11): a hung formatter is stopped
after 10 s plus 1 s per 64 Ki characters, a runaway one past 4 MiB or 8 bytes per character sent, whichever is more;
at most 2 run at once per project. Both are guards on an outside process, not on the file. Its stdout must be strict
UTF-8 text; anything else is a failure with the formatter's first line of stderr, paths made project-relative.

## The other code editors

`useFieldFormat` (`src/ui/codeFormat/fieldFormat.ts`) adds the shortcut to a CodeMirror field that is not the Files
editor or the Code panel. A piece of a file is wrapped so the formatter sees a whole file of its language and unwrapped
after (`shared/properties/formatting/formatFragment.ts`: CSS rules, a declaration list, a script, an expression), sent
through Sylvain's `formatFileText`, told with his notices (`formatNotice`), and applied with his `lineChanges` as one
transaction. Typing while the formatter ran wins. A field with locked edges or no edits binds nothing.

## Studio

Studio cannot run the project's `node_modules`: it edits through a Worker with no process to spawn. The alternative,
an in-browser formatter loaded on demand, does not fit the release budget. Measured from `prettier@3.9.9` in this
repository: `standalone.mjs` 82,490 bytes + the parsers a site needs (`babel` 318,232, `estree` 212,021, `html`
168,771, `markdown` 293,209, `postcss` 159,749, `typescript` 901,158) = **2,135,630 bytes**, before
`prettier-plugin-astro` and its compiler, against 74,242 bytes of room. It would also format with Stacki's copy instead
of the project's version and plugins.

So Studio shows no Format (its Code panel passes none, as in Sylvain's change) and its code fields bind no key: Studio
maps `fieldFormat.ts`, `astroSupport.tsx` and `formatterNotices.ts` to small modules of its own
(`studio/src/features/formatting/`), vendors only the channel list (`shared/ipc/formattingChannels.ts`,
`shared/properties/formatting/formattingTypes.ts`), and its catalog bundle leaves Desktop's `formatting` namespace out
(`DESKTOP_ONLY_NAMESPACES`, `studio/scripts/catalogBundle.ts`). Measured with `buildRelease`: **30,982,001 bytes and
2,854 files**, inside the 31,000,000-byte and 2,950-file targets. No budget change is requested.

## Astro files

`.astro` is the main file type of every Stacki project. Prettier formats it only through `prettier-plugin-astro`,
registered in the project's own config as the plugin's README recommends: `plugins: ['prettier-plugin-astro']` and an
`overrides` entry `{ files: '*.astro', options: { parser: 'astro' } }`. Prettier resolves the plugin from the project's
node_modules through that config; Stacki passes no `--plugin` flag (`shared/properties/formatting/prettierAstro.ts`).

- `format:info` says `prettierAstro`: `ready`, `not-installed` or `not-configured`. `code:format` sends an `.astro` file
  to Prettier only when ready, and answers `needs-astro-plugin` otherwise.
- Format's toast then holds **Add Astro support to Prettier** (`format:addAstroSupport`, `electron/project/formatting/prettierAstroSetup.ts`). It installs the plugin as
  a dev dependency with the project's package manager through the one safe installer (scripts blocked, everything put
  back on failure), then registers it in the config's own form: a JSON `.prettierrc*` or the package.json `prettier`
  key is edited in place with its indentation; no config at all gets the recommended `.prettierrc`; a config written as
  code, YAML or TOML is never rewritten, and its lines are shown in the app's own dialog to copy. Then it formats.
- Biome formats the HTML, CSS and JavaScript parts of `.astro` files; full support is experimental and opt-in in the
  project's own `biome.json` (`html.experimentalFullSupportEnabled`, `html.formatter.enabled`,
  https://biomejs.dev/internals/language-support/). Oxfmt (Vite+) does not format `.astro`: Format says so.

## Creating a project

`project:createAstro` and `project:createStarter` take `formatter` (`CreateFormatter`, default `prettier`). Before the
install, so the lockfile and the first commit include it, `writeFormatterScaffold` (`electron/project/formatting/`)
makes the site end with exactly the chosen formatter (`shared/properties/formatting/formatterScaffold.ts`). What the
template ships is read from its files, never assumed by name (Lumos ships Prettier and its Astro plugin):

- The template's own formatter chosen: it is left as it is.
- Another formatter chosen: the template's is swapped out first: its packages and plugins (`pluginPrefixes`, such as
  `prettier-plugin-*`), its config files, its `package.json` key and its ignore files (`.prettierignore`). Each
  script step that runs it (`prettier --write .`, `npx prettier -c src`) becomes the chosen formatter's write or check
  (Biome `biome format --write .` / `biome format .`, Vite+ `vp fmt` / `vp fmt --check`, Prettier
  `prettier --write .` / `prettier --check .`), or is dropped for No formatter, a script left empty with it. Other
  scripts, other steps and every other dependency (@astrojs/check, typescript) are left alone.
- No formatter: the template's is removed and nothing is added.
- `.vscode/settings.json` (`editor.defaultFormatter`, also per `[language]`) and `.vscode/extensions.json`
  (`recommendations`) naming a removed formatter's extension name the chosen one's, or drop it for No formatter. A VS
  Code file with comments is left as written.

Then the chosen entry's devDependencies are added (one already listed keeps its version) and its config file is
written when the project has no configuration for it:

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
