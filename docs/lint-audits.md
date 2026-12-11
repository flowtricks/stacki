# Lint audits: the project's own ESLint, Oxlint, Stylelint and Lighthouse CI

The Audits panel runs Stacki's own checks (docs/audits.md). It also shows and manages the audits a project already keeps
in its own tooling, so a project built outside Stacki keeps its audits and designers can manage them visually:

| Tool | What it checks | How Stacki reads it |
|---|---|---|
| ESLint | Markup accessibility in `.astro` (eslint-plugin-astro), code rules | `eslint --format json-with-metadata`, `--print-config`, rule meta from ESLint's API |
| Oxlint (Vite projects only) | Code rules in scripts: .js/.ts, an `.astro` file's frontmatter and `<script>` blocks, never its markup | `oxlint --format json` (or `vp lint …` in Vite+), `--print-config`, `--rules --format json` |
| Stylelint | CSS and design tokens, `.astro` `<style>` blocks through postcss-html | `stylelint --formatter json --output-file`, `--print-config` |
| Lighthouse CI | Speed, accessibility, SEO and best-practice assertions on built pages | `lhci autorun`, `.lighthouseci/assertion-results.json` and the reports beside it |

The Audits panel and Settings → Audits show and manage them (below, "In the panel" and "In Settings"). Every built-in
check one of these tools covers moved here as a recommended audit (below, "Built-in checks that moved"); the few Stacki
keeps (docs/audits.md) are shown beside these. These audits replace the regular-expression custom audits an older
Stacki kept in `.stacki/audits.json`: a file that still holds them still loads, nothing runs them, the next save drops
them, and the panel says so once (docs/audits.md). Studio (hosted) has no Audits panel: Desktop only.

Code: contract `shared/properties/lintAudits/`, channels `shared/ipc/lintAuditsChannels.ts`, main
`electron/project/lintAudits/`, config text edits `electron/properties/lintAudits/lintConfigText.ts`, handlers
`electron/handlers/lintAuditsHandlers.ts`. Contract details: docs/contracts.md, "Lint audits".

## In the panel

Code: `src/features/audits/lint/` (bridge, store, runner, view, rows, dialogs), mounted by `AuditsPanel.tsx`; the runner
(`useLintAuditRunner.ts`) is mounted with the shell in `src/app/shell/DesktopAudits.tsx`.

- **Findings beside Stacki's own.** Each tool's findings group by rule, under the panel's priorities (High first; under each
  priority Stacki's rules, then the tools'). A row has the rule's derived icon tinted by priority, its title (Stacki's
  plain title for a recommended rule, else the tool's own), a tag naming the tool, and the count. Opened: the rule id, the
  tool's description (or why a recommended rule matters), a Docs link, then findings by file (Lighthouse: by page), each
  the tool's message and `file:line:column` (Lighthouse: what was measured, or the element's selector). Categories:
  accessibility, SEO and performance join the panel's own; CSS joins Design tokens; code and best practices get dropdown
  entries of their own while a tool reports them. The header count and category counts include the tools' findings.
- **Go to a finding.** In a page or component, the line becomes the deepest element whose source holds it (the tree the
  last built-in audit read, `lintPlaces.ts`) and that element is selected as a built-in row selects it; a line no element
  holds opens the file. Any other file (a script, a stylesheet) opens as code at the line. A Lighthouse finding opens the
  page whose route it measured.
- **Runs.** ESLint and Stylelint run on the built-in static audit's triggers (project, Site / This page, the open file,
  its save, files on disk, Re-audit), debounced; never two runs of one tool at once, and an answer that is not the newest
  run's is dropped. Site lints the project; This page lints the open file. Lighthouse CI runs by itself the first time the
  panel opens on a project, then only from its row's Rescan or the header's Audit again (Stop while it measures). Each page is measured once unless
  the config sets `ci.collect.numberOfRuns`. The tools' setup is read once per project, on Re-audit, when a config file changes on disk,
  and from every write's answer.
- **Long lists** draw 100 places (or findings) at a time with "Show N more": nothing is left out (AGENTS.md rule 11).
- **Setup, one calm row per tool, one next step:** Not installed → Install… (the plan dialog: packages, exact versions,
  the command; installs on Install). Installed, no config → Add recommended audits (the picker). Needs wiring → Finish
  setup… (the exact lines as a diff; Approve writes them, Not now writes nothing and a toast says what is missing).
  Config error → the tool's own words (two lines, the rest in the tooltip) and Open config. Needs Chrome → said plainly,
  with an (i) on how to give Lighthouse a Chrome; no action. A project that already has its own setup is never asked to
  update it, even when Stacki's include was written by an older Stacki (below, "TypeScript and generated folders"). A project with no tool set up sees one card instead: "Check your code too", whose second line says
  that alt text, placeholder copy, raw sizes and speed are checked here now, with Add recommended audits for all three. In the panel, a click
  on a row (any state; its name is the keyboard's button) opens Settings → Audits on that tool's tab; the row's own
  buttons do only their action.
- **Recommended audits** (the picker, from the card, a tool row, the panel's ⋯ or Add audit's first row): grouped by tool,
  and under each tool by category (a small muted heading per category: the list is long and has no cap), each row its icon, plain title and one sentence on why, as the app's own checkbox, and beside it the severity it is
  added at: a choice of Error or Warning (the severity switcher, below), starting at the recommended one. Off is not
  offered: a rule that is not wanted is unticked. Changing a row's severity never ticks or unticks it. Every addable row
  starts ticked (one click for the default set); a rule the project sets shows the read-only tag "Already set · <its
  severity>", ticked and disabled, and is never sent. The footer counts what will be added and how many at each severity
  (the tags). Review changes plans each tool (an install first when the tool, or a plugin a picked rule needs, is
  missing; after installing, the adds are planned again, with the chosen severities, and shown). The review gives each
  tool a header: its mark (`LintToolLogo.tsx`), its name, a quiet count chip ("26 audits") and "Installs first" when it
  installs before it adds. An install lists its packages (name, then version) in one fill with the command folded behind
  "Show command" (it opens to the highlighted command, wrapped, never a sideways scroll); how an install is kept safe is
  said once under every tool, not per tool. An add lists each rule with the tag of its severity, then the files and
  lines, what is skipped and the wiring lines (with "Also add these lines to …"). The main button says what it does:
  "Install 7 packages" when the review installs (the rules are shown again after), "Add 26 audits" when it only adds.
  Settings' Install… dialog draws the same package list, folded command and note. Apply writes; a toast offers Undo. No "set all to" per tool: one choice per row keeps each row's
  severity visible where it is chosen.
- **The severity switcher** (`SeverityTag.tsx`, shared by the picker and Settings): the closed control is the severity's
  tag, red Error with an exclamation in a circle, orange Warning with the warning triangle, neutral Off with the hidden
  eye (all three from the Central icon set), and a chevron; the open menu lists each choice as the same tag over its
  one-line explanation, with the check at the end of the chosen row. A read-only severity is the same tag.
- **Turn off** (a rule's ⋯) sets it Off after its dry run. Every failure is a toast; nothing is appended to the panel.

## Silencing

Owner's decision (2026-12-09): a warning can be silenced from its finding row, and everything silenced is listed with
Restore; Silence replaces the panel's old Ignore (docs/audits.md, "Silencing"). Each tool's own mechanism is used, so the
command line agrees with Stacki and nothing of Stacki's is written into the project's files.

Code: comments read and taken out `shared/properties/lintAudits/lintSilences.ts` (pure); where a new comment goes
`electron/properties/lintAudits/lintSilenceWrite.ts`; the files a run reads `electron/project/lintAudits/lintSilenceScan.ts`;
the operations `silence` and `unsilence` in the service; the dialog `src/features/audits/lint/LintSilenceDialog.tsx`
(on `SilenceDialog.tsx`); Restore `lintSilenceActions.ts`; the list `src/features/audits/SilencedList.tsx`.

| Choice | ESLint | Oxlint | Stylelint | Lighthouse CI |
|---|---|---|---|---|
| Just this spot | `eslint-disable-next-line rule -- why` above the line | `oxlint-disable-next-line rule -- why` | `/* stylelint-disable-next-line rule -- why */` | not offered |
| This whole file | `/* eslint-disable rule -- why */` at the start of the finding's part | the same, `oxlint-` | at the start of the first `<style>` or the stylesheet | not offered |
| This rule everywhere | the rule set to Off (`set-severity`, the same dry run as Turn off) | same | same | the assertion set to `off` |

- **The form follows the place** (checked with ESLint 10.16 + eslint-plugin-astro 3.2, Oxlint 1.97, Stylelint 18.2 and
  Astro's compiler on probe files: the finding goes away, other findings stay, the rendered HTML is unchanged, and
  Restore gives back the exact bytes). Code (a script, the frontmatter, a `<script>`): `// …`. CSS: `/* … */`. Astro
  markup: `{/* … */}`, which renders nothing. Code inside a markup expression: `/* … */`. A line inside an opening tag
  (an attribute on its own line): nothing is valid there for both Astro and ESLint (`{/* */}` breaks ESLint's parser, a
  bare `/* */` renders as attributes), so the element is wrapped in `{/* eslint-disable rule */}` … `{/* eslint-enable
  rule */}`. No safe place (inside a string or template, `<pre>`, `<textarea>`, `is:raw`, a JSX line that starts markup,
  markup Oxlint or Stylelint does not read): the choice is dimmed with why in its tooltip.
- **This whole file, in an .astro file.** ESLint and Oxlint read the frontmatter (with the markup, for ESLint) and each
  `<script>` apart, and a disable comment in a part where the rule finds nothing is itself reported (ESLint 9+ reports
  unused directives by default), so the comment goes at the start of the finding's own part: the frontmatter (one is
  added for ESLint when the file has none) or that `<script>`. Stylelint's ranges run by line, so its comment at the top
  of the first `<style>` reaches every later block; a `style=""` attribute above the first `<style>` stays reported.
- **Dry run first.** Every choice is planned as the dialog opens (main places the comment, or says where it cannot), the
  chosen plan's diff is shown, and Silence applies only that plan; a toast offers Undo (one text step, like every lint
  change). A rule set in a config written as code cannot be turned off from here (`set-in-code`, dimmed with the file).
- **What is silenced.** Each ESLint, Oxlint and Stylelint run also reads every disable comment of that tool in the files
  it covered (the whole project, skipping generated and hidden folders, or the open file), whoever wrote them: one entry
  per rule a comment names, with how far it reaches (one line, lines A–B up to the `-enable` that names the rule, the
  whole file, or from a line to the end), the reason after ` -- `, and the comment's lines. A comment naming no rule is
  "Every rule". `// eslint-disable` (a line comment) is not listed: the tools pass over it. "Everywhere" lists the rules
  turned off in a config the project or Stacki wrote (a data config or Stacki's include), never the many a preset in code
  leaves off.
- **Restore.** One action: the rule is taken out of exactly the comments on the silence's lines (a comment naming other
  rules keeps them; a comment alone on its line takes its line with it; a range's `-enable` that names the rule goes too,
  a bare `-enable` stays). A comment that moved since the list was read is refused (`changed`), never guessed. A rule
  off everywhere comes back at its recommended severity, else Warning. Both are a toast with Undo.

## Oxlint

Owner's decisions (2026-12-07): Oxlint is offered **only in a Vite project**, and its configs are edited as "A + B with a
read-only fallback". Code: detection `electron/project/lintAudits/lintDetect.ts` (`detectOxlint`), the literal editor
`electron/project/lintAudits/oxlintLiteralConfig.ts`, outputs `lintToolOutput.ts` (`parseOxlint*`), plans `lintRulePlan.ts`.

- **Where it is offered.** A Vite project: `vite` or `vite-plus` in the `dependencies` or `devDependencies` of the
  project's package.json or its workspace root's, or a `vite.config.*` in the project. Anywhere else main leaves Oxlint
  out of the status, so no tool row, picker group, Settings tab or run names it. A project that already has Oxlint
  installed or configured (`.oxlintrc.json`, `.oxlintrc.jsonc`, `oxlint.config.ts`/`.mts`) lists it wherever it is:
  existing audits are never hidden. An Astro site depends on Vite only through Astro, so it is not a Vite project.
- **Plain Oxlint.** Installs `oxlint` (pinned 1.97.0) as a dev dependency through the project's package manager, like
  ESLint. Config: `.oxlintrc.json` (JSON with comments and trailing commas), edited key by key in place; `oxlint.config.ts`
  is code, read through the tool only. With no config, adding audits creates `.oxlintrc.json` (`{ "rules": { … } }`).
- **Vite+** (`vite-plus` declared or installed, or a `vite.config.*` whose export has a `lint` block). Vite+ bundles its
  own Oxlint and reads the `lint` block of vite.config; its docs advise against a separate `.oxlintrc.json`. So Stacki
  runs `vp lint` (vite-plus's own `vp` bin, with Oxlint's flags after `lint`), installs `vite-plus` (pinned 1.9.0) when it
  is missing, never a second `oxlint`, and edits `lint.rules` in place. **When a Vite+ `lint` block and `.oxlintrc.json`
  both exist, the block wins**; the other file is never touched. With no lint block and no Oxlint config, the first add
  writes a `lint: { rules: { … } }` block into a vite.config whose export is a plain object; otherwise it creates
  `.oxlintrc.json`, which `vp lint` also reads.
- **The literal-only edit.** A vite.config is code, so it is edited only while the path is plain values written out: the
  default export (`export default defineConfig({ … })`, `export default { … }`, `module.exports = …`, through `satisfies`
  or `as`) is an object literal with no spread, `lint` is an object literal with no spread, and `lint.rules` an object
  literal whose keys are names or strings and whose values are strings, numbers, booleans, null and lists and objects of
  them. Other keys of `lint` may be code. TypeScript's parser (a runtime dependency already) finds the spans; an edit
  replaces only the changed property's span (a new one goes after the last, in the object's own indentation, quotes and
  trailing-comma style; a removed one takes its line and any comment after it on that line); every other byte stays.
  Anything else (a spread, a variable, a call, a function config, a computed key) is **code**: the rules are read from
  `vp lint --print-config`, the setup row carries `readOnly: 'vite-lint-code'` and an (i) ("The lint block in
  vite.config.ts is built with code, so Stacki only reads it…"), each rule is locked like any rule set in code, and a
  change is `set-in-code`. Nothing else in a code config is ever parsed.
- **Rules and words from the tool.** `--print-config` gives every rule Oxlint runs, its categories' rules written out
  (`deny`/`warn`/`allow` read as Error/Warning/Off). `--rules --format json` gives each rule's docs link and whether it
  fixes; it has no descriptions, so a rule's title is its id. One id per rule, the config's spelling: a core rule bare
  (`no-debugger`, never `eslint/no-debugger`), a plugin's `<plugin>/<rule>` (`typescript/…`, `jsx-a11y/…`, `unicorn/…`;
  `--print-config`'s `jsx_a11y` and a report's `eslint(no-debugger)` normalize to it). A rule a config writes as
  `eslint/no-debugger` is edited under that key.
- **Category rules.** Oxlint turns whole categories on (correctness, by default). Such a rule is listed as data, so its
  severity can be set: the change writes its entry into `rules`. It is not "set by the project", so a recommended entry
  for it stays addable and writes its entry at the chosen severity; Remove is refused (there is no entry to take out; Off
  stops it).
- **Runs.** `oxlint --format json --no-error-on-unmatched-pattern --ignore-pattern=<each generated folder> .` (or the
  open file), the project as working directory; exit 0 and 1 are reports. Oxlint prints a config it cannot read on stdout,
  not JSON: that is `failed` with its words. Generated folders are also dropped when the report is read. A diagnostic
  without a rule (`code`) is a file Oxlint could not parse: the one "File couldn't be read" row (`parse-error`).
- **.astro files.** Oxlint reads an `.astro` file's frontmatter and `<script>` blocks (verified on a real run: a
  `debugger` in the frontmatter at 5:1 and in a `<script>` at 14:7), never its template. It reports places in the .astro
  file's own lines, so a finding jumps like ESLint's (`lintGo.ts`, `lintPlaces.ts`). Its recommended entries are
  code-correctness rules only; markup and accessibility need ESLint with eslint-plugin-astro, which the (i) beside
  Oxlint's name says in its row and in the picker.
- **No build step.** "Run when the site builds" does not manage Oxlint (`LINT_GATE_TOOLS`): Vite+ runs it as `vp lint`,
  a subcommand the build chain's one-binary-per-tool reading (`eslint`, `stylelint`, `lhci`) cannot tell apart from
  `vp build` or `vp dev`, and Vite+ chains its own checks (`vp check`). Oxlint's Settings tab has no build card; a
  `set-build-gate` for it is refused at the boundary.
- **Its mark.** No Oxlint logo is approved, so its rows show the Central set's braces icon in the text color
  (`LintToolLogo.tsx`). Nothing of Oxlint's artwork is drawn or vendored.

## In Settings

Settings → Audits has tabs: **Stacki** (the built-in checks, as before) and one per tool, with the number of audits on.
A tool's tab: its setup row, a search, "Show off (N)" (rules that are off are tucked away), Add audit, then its audits by
category in collapsible groups. A row: icon, title over the rule id, the description behind (i), a Docs link, and how loud
it is in the severity switcher: Error ("Fails a build or check"), Warning ("Shown, but a build still passes"), Off; its ⋯:
Rename…, Edit options… and Remove…. A rule set in a config written as code is read-only: its severity's tag, drawn the
size of the switcher with a lock where the chevron would be, and a tooltip naming the file to change it in; its ⋯ has
Rename… only. A group's heading has no fill at rest; hover and keyboard focus give it a row's fill.

- **Rename** (`set-name`): the person's name for an audit, shown in Settings and the panel in place of any title, with the
  rule id still under it. It is kept in the tracked `.stacki/audit-names.json`
  (`{ "version": 1, "names": { "<tool>": { "<rule id>": "<name>" } } }`, `lintAuditNames.ts`), so the tool's config is
  never touched. Emptying the field (or typing the original) takes the name back; the last one removes the file. It is the
  one change with no dry run dialog: the name shows at once, and the toast offers Undo (`lintRename.ts`). A file that does
  not parse renames nothing and is never written over (`unreadable`).

- **Edit options**: a friendly field when the shape is plain (a Lighthouse `minScore` as 0 to 100, `maxNumericValue`, a
  number such as `max-nesting-depth`, a list of words such as `unit-allowed-list`), else the options as JSON in the code
  editor, checked before Continue (`lintOptionFields.ts`).
- **Add audit → Your own audit**: what to look for (Stylelint: a CSS value, properties or units to avoid; ESLint: an
  import, a browser global or a code pattern to avoid; Lighthouse: a category's lowest score; any tool: any rule by name
  with JSON options), the message people see and how loud. It writes the tool's own rule (`lintCustomRule.ts`); when the
  project already sets that rule where Stacki may edit it, the entry is added to it (`set-options`), never replacing it.
- Every change but a rename shows its dry run (the plan dialog), then a toast with Undo (then Redo).

## When the site builds

Setting a rule to Error does not by itself stop a publish: Error only makes the tool exit non-zero **when something runs
it**. Settings → Audits offers to make the project's own `build` script run the tools, so an audit set to Error fails a
build wherever the site is built; Warnings are printed and the build goes on. Stacki adds no switch of its own that
blocks publishing.

Code: decisions `shared/properties/lintAudits/lintBuildGate.ts` (pure), files
`electron/project/lintAudits/lintBuildGateFiles.ts`, the operation `set-build-gate` in the service, the card
`src/features/audits/lint/BuildGateSection.tsx` (mounted at the top of each tool's tab by `LintToolsSection.tsx`), the
toast `src/features/audits/lint/buildStopToast.ts` (mounted by `src/app/shell/DesktopPublishButton.tsx`).

### What it writes: package.json `scripts` only

The package manager is the project's own (`packageManager` field, else the lockfile: `package-lock.json`, `pnpm-lock.yaml`,
`yarn.lock`, `bun.lock(b)`; else npm) and names the scripts in the chain: `npm run`, `pnpm run`, `yarn`, `bun run`.

| | Script it adds when none can be reused | Command |
|---|---|---|
| ESLint | `lint` (else `lint:js`, `lint:eslint`) | `eslint .` (the project's own config and ignores; no `--max-warnings`, so only Errors fail) |
| Stylelint | `lint:css` (else `lint:styles`, `lint:stylelint`) | `stylelint "**/*.{css,astro}" --ignore-pattern "dist/**" --allow-empty-input` |
| Lighthouse CI | `lighthouse` (else `lhci`, `lighthouse:ci`) | `lhci autorun` (a script of its own, never in `build`) |

- A script the project already has that runs only lint tools, one of them this one, without `--fix`, is reused (the
  conventional name first). A script is never overwritten or renamed; a name taken by something else is skipped.
- `build` becomes an explicit chain, ESLint first, then Stylelint, then the build as it was:
  `"npm run lint && npm run lint:css && astro build"`. Never `prebuild`: pnpm, Yarn 2+ and Bun do not run pre scripts by
  default. Only the inserted text changes; the rest of the line stays byte for byte.
- No `build` script, or one that is not plain commands joined by `&&` (`;`, `||`, a pipe, a lone `&`, subshells, `$(…)`,
  redirects, a line break, `cross-env`): **Needs manual setup**, with the exact script line to add and what `build`
  must run first. Nothing is guessed.
- Stylelint's glob is the panel's own (stylesheets and `.astro` `<style>` blocks, parsed by the postcss-html override
  Stacki writes in `stylelint.stacki.json`); `dist/` is skipped because a build that ran before leaves its CSS there,
  and Stylelint skips `node_modules` by itself. If the project's own config lacks the `.astro` override, the build fails
  the way the panel's run does: fix it in the panel first.
- Lighthouse CI needs a built site, a server and Chrome, which a host's build usually lacks, so it is only offered as a
  script a CI runs (`npm run lighthouse`); the card says so.

Each change is a dry run first (the plan dialog shows package.json's lines), one atomic step (package.json edited key by
key through the JSON span editor: key order, indentation, the trailing newline and every other key stay), undone and
redone as one step like every lint-audits change, and a step that changes nothing is `nothing-to-do`. Nothing is
installed: a tool that is not installed or has no config is **Not available**: the card says what comes first, and the
setup row right below it has that step (Install…, Add recommended audits).

**Turning it off** takes out what runs the tool: each segment of `build` that is the tool's own (`eslint .`, or a run of a
script that is just that), so the rest of `build` is restored exactly, and the scripts Stacki added. Stacki records the
scripts it added in `.stacki/build-gate.json` (`{ "scripts": { "lint": "eslint ." } }`); a script is removed only while it
still holds the recorded command and nothing else runs it. One changed since, or still used by another script, is kept
and the dry run says which and why (`kept`). A record that does not parse names nothing, so nothing is removed on its word.

### States (`LintBuildGate`, per tool in `LintAuditsStatus.build`)

| State | When | The card |
|---|---|---|
| `on` | `build` runs the tool, itself or through a script (npm: also `prebuild`) | Switch on; the command the build runs first. `removable: false` (a script that does more, `prebuild`, a build that is only the lint): switch disabled, the reason in the tooltip |
| `off` | nothing runs it | Switch off |
| `partly` | `build` names the tool's script but it is missing (`script-missing`), or only `prebuild` runs it and the manager skips pre scripts (`pre-script-skipped`) | Mixed switch and why; on fixes it |
| `manual` | no `build`, or a complex one | The lines to add, highlighted; switch disabled |
| `unavailable` | the tool is not installed, has no config, its config errors, or there is no package.json | What to do first (the setup row below has the step); switch disabled |

### Where it takes effect

Stacki's Publish runs the project's script through npm, `npm run build` (Settings may name another script, `buildScript`:
then the chain must be in that script), in a temporary copy of the committed files with the project's `node_modules`
(`electron/project/publishSnapshot.ts`, `publishCommands.ts`). npm runs the chain in a shell, so a chain written for
pnpm, Yarn or Bun needs that manager on the PATH, as it does in a terminal.

| Destination | Who runs `build` | An audit set to Error |
|---|---|---|
| Cloudflare Pages, Cloudflare Workers (production and other destinations) | Stacki, locally, then uploads | Stops Stacki's Publish before anything is uploaded |
| Netlify (with or without a build command in `netlify.toml`), Netlify alias | Stacki, locally | Stops Stacki's Publish |
| Custom host with a deploy script, a script destination | Stacki, locally, then the script | Stops Stacki's Publish |
| Vercel production | Stacki runs `npm run build` locally first, then Vercel builds again remotely | Stops Stacki's Publish; Vercel's own build also stops if its build command is the project's `build` |
| Vercel preview, a host destination on Vercel | Vercel, remotely | Vercel's build log shows it, if its build command is the project's `build` |
| GitHub only, custom GitHub auto-deploy, a deploy link, a branch destination | The host, after the push (Cloudflare Pages or Netlify Git builds, Vercel, …) | The host's build log shows it, if the host's build command is `npm run build` (the default for Astro); a host set to run `astro build` itself skips the chain |

When Stacki's own build stops, the publish dialog keeps its failure ("npm failed (exit 1)…"; the build's output is not
kept, it may hold credentials). If the project's `build` runs ESLint or Stylelint, the tools run over the project and,
when they report Errors, one toast says "The build stopped: N audits set to Error are broken", the first three findings
(rule and `file:line`) and Open Audits; a build that failed for another reason gets no second toast.

## What the contract carries

- **Per tool, a setup state** (`LintToolSetup`):
  - `not-installed`: the tool's package is not in the project's `node_modules` (its workspace root counts). Carries the
    install plan.
  - `no-config`: installed, no config file.
  - `configured`: installed, with a config the tool reads.
  - `needs-wiring`: Stacki's include file exists but the config written as code does not read it yet (below).
  - `needs-chrome`: Lighthouse CI is set up but no Chrome was found (`CHROME_PATH`, then the usual install places; nothing
    is launched to look). Not a failure.
  - `config-error`: the tool could not read its own config; its words, without the project path.
- **Every audit the tool runs** (`LintAudit`): rule id, plugin, severity (`error`, `warning`, `off`), options, where the
  setting is written (a data config, Stacki's include, or code), category, icon, priority, and the tool's own title,
  description and docs link.
- **Findings** of a run (`LintFinding`): rule, severity, message, file and place, whether the tool can fix it, and for
  Lighthouse the page, the failing element's selector and snippet, and what was measured.
- **Recommended audits** with their state: `available`, or `already-set` with the project's own severity.

## Severity, category, priority: from the tools

There is no catalog of rule descriptions or icons in Stacki: titles, descriptions and links come from the tools.

| | ESLint | Stylelint | Lighthouse CI |
|---|---|---|---|
| Severity | `"error"` / `"warn"` / `"off"` (or 2/1/0) | `severity: "error" \| "warning"` (else `defaultSeverity`), `null` is off | assertion level `error` / `warn` / `off` |
| Title, description, link | `meta.docs.description` and `.url` from ESLint's API | the rule id; the link from the warning's `url` | the report's audit `title` and `description`, the assertion's documentation link |
| Category | accessibility when the rule or plugin is an accessibility one (`jsx-a11y`, `a11y`, `aria`), else code | accessibility likewise, else CSS | Lighthouse's own category (`categories:<id>`, or the category whose audits list it) |

Severity is what makes a build fail (`error`) or warn. Priority: error is high, warning medium, off low; a Lighthouse
warning that weighs 5 or more in its category's score is high.

## How an audit's icon is chosen

`shared/properties/lintAudits/lintAuditIcon.ts`. Nothing is written into the project for it. The rule id (then its plugin,
then its title) is split into words at `/ - _ . : @`, spaces and camelCase (`noAriaHidden` → no, aria, hidden; digits stay
with letters: `h1`, `a11y`), and matched against this table in order; the first row that matches wins. Words match
whole, never inside another word (`alt` never fires on `default`), and a word ending in `s` also matches its singular. A
name with no known word takes its category's icon: accessibility → accessibility, SEO → tag, performance → gauge, best
practices → star, CSS → variable, code → braces.

| Icon | Words (phrases in quotes) |
|---|---|
| contrast | contrast |
| hide | hidden, hide, invisible, "aria hidden", "visually hidden", "display none" |
| placeholder | placeholder, lorem, ipsum, todo, fixme, dummy |
| hash | id, hash, "duplicate id" |
| image | alt, img, image, picture, figure, svg, media, video, caption, icon, favicon |
| droplet | color, color, hex, hsl, hsla, rgb, rgba, swatch, palette, oklch, oklab |
| heading | heading, h1 to h6 |
| layers | zindex, layer, stack, stacking, important, specificity, "z index" |
| variable | variable, token, "custom property", "strict value", "design token" |
| clock | time, timing, latency, tbt, duration, delay, ttfb, cache |
| block | cls, layout, shift, reflow |
| chart | weight, byte, bytes, budget, kilobyte, resource |
| link | link, anchor, href, url, crawlable, redirect |
| target | target, blank, noopener, noreferrer, rel |
| globe | lang, language, locale, i18n, hreflang, crawl, indexable |
| form | form, input, label, field, autocomplete, select, textarea, fieldset |
| accessibility | accessibility, a11y, aria, role, tabindex, focus, focusable, keyboard, key, accesskey, autofocus, screen, reader, iframe, frame, scope, distracting, landmark, bypass, interactive, noninteractive, activedescendant |
| gauge | performance, speed, lcp, fcp, inp, render, blocking, defer, preload, bootup, insight, minified, unminified, "largest contentful paint", "first contentful paint", "speed index" |
| tag | seo, meta, title, description, canonical, og, twitter, robots, structured, viewport |
| text | font, typography, text, letter, word, whitespace, typeface, "line height" |
| ruler | unit, px, rem, em, size, width, height, length, spacing, margin, padding, gap, radius, dimension |
| file | file, filename, import, export, path, extension, module, txt, sitemap |
| braces | script, js, javascript, eval, console, debugger, alert, unused, directive, selector, nesting, vendor, prefix, duplicate, property, properties, code, third |
| star | quality, practice, "best practices" |

Every recommended audit resolves by a word (a test holds this). The icons are the panel's existing set
(`LINT_AUDIT_ICON_COMPONENTS`, src/features/audits/AuditIcons.tsx); no new audit icon was added. The severity tags' Error icon, exclamation-circle, was added to the
Central set from its Figma file (component set 13649:26254); Warning uses the existing warning triangle.

## Recommended audits

`shared/properties/lintAudits/lintRecommended.ts` is the one catalog: each entry is a rule verified to exist in the pinned
version, a plain title, one sentence on why it matters, the entry it writes, and the packages it needs. Each is addable
alone (no two share a rule id). "Add recommended audits" adds the ones the person picks, each at its recommended severity
or the one the person chose for it (`add-recommended`'s `severities`, written in the tool's own spelling: ESLint `"error"`
/ `"warn"`, Stylelint's `severity` key, left out when it is the project's `defaultSeverity`, Lighthouse CI `error` /
`warn`, the entry's options kept); a rule the project already sets, at any severity, is reported `already-set` and
skipped, never replaced, whatever severity was chosen for it.

Pinned versions (checked 2026-12-06; Oxlint and Vite+ 2026-12-07): Oxlint 1.97.0, vite-plus 1.9.0 (bundles Oxlint
1.96.0), ESLint 10.16.0, eslint-plugin-astro 3.2.3, @typescript-eslint/parser 8.74.0 with
TypeScript 6.0.3 (the parser accepts TypeScript below 6.1; a project that already has TypeScript keeps its own), eslint-plugin-jsx-a11y-x 0.2.1 (the
fork with ESLint 10 support; eslint-plugin-jsx-a11y 6.10.2 declares ESLint 9 at most, and eslint-plugin-astro's accessibility
rules accept either), Stylelint 18.2.0, postcss-html 2.0.1, stylelint-declaration-strict-value 1.13.0, @lhci/cli 0.16.1
(Lighthouse 13.6.0).

- **ESLint** (accessibility in `.astro` through `astro/jsx-a11y/*`): alt text, anchor content, anchor validity, heading
  content, iframe title, no positive tabindex, real ARIA attributes and roles, roles with their required props, no
  autofocus, page language and valid language codes, nothing focusable inside `aria-hidden`, labels tied to fields, video
  captions, no redundant roles, no tab stops on static elements, clicks with key events, no marquee/blink, table `scope`;
  `astro/no-set-html-directive`, `astro/no-conflict-set-directives`; core `no-alert` (custom dialogs only), `no-debugger`,
  `no-eval`, `no-console`; No placeholder text or images (`no-restricted-syntax`, below).
- **Oxlint** (each id checked in 1.97.0's `--rules --format json`, kept as `oxlint-rules.json`): `no-debugger`,
  `no-eval`, `no-alert` (Error), `no-console`, `no-unused-vars`, `eqeqeq` (Warning). No markup or accessibility rule: Oxlint
  does not read an .astro template.
- **Stylelint**: no hex colors (`color-no-hex`), no raw color functions (`function-disallowed-list`), no named colors,
  spacing and type sizes from variables (`scale-unlimited/declaration-strict-value`), px kept in variables
  (`unit-disallowed-list`), no `!important`, no duplicate properties or selectors, no id selectors,
  fonts with a generic fallback, nesting at most 5 deep.
- **Lighthouse CI** (Lighthouse 13 ids): performance, accessibility, SEO and best-practices scores of 0.9; largest
  contentful paint 2.5 s, layout shift 0.1, total blocking time 200 ms, page weight 1.6 MB, `render-blocking-insight`,
  `image-delivery-insight`, `font-display-insight`, `unused-javascript`, `third-parties-insight`, `meta-description`,
  `document-title`, `link-text`, `image-alt`, `color-contrast`, `is-crawlable`, `canonical`, `meta-viewport`,
  `button-name`, `label`, `select-name`, `link-name`, `heading-order`, `aria-hidden-focus`, `unsized-images`,
  `lcp-discovery-insight` (each verified in Lighthouse 13.6.0's default config).
- **Dropped** because the pinned version does not have them: Lighthouse 13 removed `render-blocking-resources`,
  `uses-responsive-images`, `modern-image-formats`, `offscreen-images`, `font-display`, `third-party-summary` (replaced by
  the insight audits above) and has no `viewport` (it is `meta-viewport`). eslint-plugin-astro has no button-content rule;
  `control-has-associated-label` covers it but is noisy, so it is left out. `astro/no-unused-css-selector` is left out: it
  flags selectors used only through `is:global` and components, which Stacki's projects rely on.

## Built-in checks that moved

Owner's decision (2026-12-06): every built-in check a lint rule or a Lighthouse audit covers in substance is now a
recommended audit of that tool, and the built-in is gone (its id, finder, row, settings, strings and tests). A project
that had its findings sees them again once it adds the recommended audits; the "Check your code too" card and Settings →
Audits → Stacki say where they went, in one line each. No toast. What stayed built in, and why: docs/audits.md, "Checks".

Evidence: real ESLint 10.16.0 (eslint-plugin-astro 3.2.3, eslint-plugin-jsx-a11y-x 0.2.1, @typescript-eslint/parser 8.74.0)
and Stylelint 18.2.0 (postcss-html 2.0.1, stylelint-declaration-strict-value 1.13.0) runs on probe projects with exactly
the files Stacki's planner writes; the reports are the fixtures `eslint-moved-checks-report.json`,
`eslint-placeholder-report.json`, `eslint-typescript-report.json`, `stylelint-raw-values-report.json` and
`stylelint-colors-units-report.json`, pinned by `test/shared/properties/lintAudits/lintToolOutput.test.ts`. Lighthouse
needs Chrome, which no test launches: its audit ids were checked in Lighthouse 13.6.0's default config, not run.

| Built-in check | Now | Evidence | Match |
|---|---|---|---|
| Missing alt text (`img-alt`) | ESLint `astro/jsx-a11y/alt-text`; Lighthouse `image-alt` (rendered) | fires on `<img>` and Astro's `<Image>` | full |
| Unnamed link (`link-name`) | ESLint `anchor-has-content`; Lighthouse `link-name` | fires on `<a href>` with nothing inside | full |
| Missing lang (`html-lang`) | ESLint `html-has-lang`, `lang` | fires | full |
| Invalid role (`aria-role`) | ESLint `aria-role` | fires on `role="buton"` | full |
| Positive tabindex (`tabindex-positive`) | ESLint `tabindex-no-positive` | fires | full (no fix button) |
| Untitled iframe (`iframe-title`) | ESLint `iframe-has-title` | fires | full (no fix button) |
| Hidden but focusable (`aria-hidden-focusable`) | ESLint `no-aria-hidden-on-focusable` (the element itself); Lighthouse `aria-hidden-focus` (inside a hidden parent) | ESLint fires; Lighthouse not run | partial: the inside case needs Lighthouse |
| Unnamed button, unlabelled icon button (`button-name`, `svg-button-label`) | Lighthouse `button-name` | not run (Chrome) | partial: rendered only, on demand |
| Unlabelled field (`control-label`) | Lighthouse `label`, `select-name` | not run | partial: rendered only, on demand |
| Skipped heading level (`heading-order`) | Lighthouse `heading-order` | not run | partial: rendered only, on demand |
| Low contrast (`contrast`) | Lighthouse `color-contrast` | not run | full in substance (axe's own contrast), on demand |
| Missing title, missing description, hidden from search, vague link text (`title-missing`, `description-missing`, `noindex`, `link-text`) | Lighthouse `document-title`, `meta-description`, `is-crawlable`, `link-text` | not run | full in substance, on demand; the project's NOINDEX list is not read |
| Image without size, large image (`img-dimensions`, `img-large`) | Lighthouse `unsized-images`, `image-delivery-insight` | not run | partial: no width/height fix button; "large" is Lighthouse's savings measure, not 500 KB |
| Speed (`perf-lcp`, `perf-cls`, `perf-tbt`, `perf-weight`, `perf-blocking`, `perf-image-size`, `perf-image-format`, `perf-fetchpriority`, `perf-font-display`, `perf-third-party`) | Lighthouse `largest-contentful-paint`, `cumulative-layout-shift`, `total-blocking-time`, `total-byte-weight`, `render-blocking-insight`, `image-delivery-insight`, `lcp-discovery-insight`, `font-display-insight`, `third-parties-insight` | not run | full in substance; thresholds are Lighthouse's (LCP 2.5 s, CLS 0.1, TBT 200 ms, 1.6 MB) |
| Placeholder text (`placeholder-text`) | ESLint No placeholder text or images (`no-restricted-syntax`) | fires in template text, copy attributes, frontmatter and script strings | partial (below) |
| Placeholder image (`placeholder-image`) | the same rule, `src` addresses | fires on placeholder hosts and "placeholder" file names, `<img>` and `<Image>` | partial (below) |
| Raw color (`token-color`) | Stylelint `color-no-hex`, `function-disallowed-list`, `color-named` | fires | partial (below) |
| Raw value (`token-value`) | Stylelint `scale-unlimited/declaration-strict-value` | fires in stylesheets, `<style>` blocks and `style=""` | partial (below) |
| Unit outside a variable (`token-unit`) | Stylelint `unit-disallowed-list` `px` | fires; custom properties and border/outline widths are exempt | partial (below) |

### Partial matches (for the owner's veto)

- **Lighthouse-only checks** (button and field names, heading order, contrast, title, description, noindex, image size,
  speed): Lighthouse measures the built page, needs Chrome and runs only on demand, so these no longer show as you edit.
- **Placeholder text and images**: ESLint sees text written in source, never text that comes from CMS data or props
  rendered from a constant (the old rendered pass found those). A project that already sets `no-restricted-syntax` for
  its own patterns shows the entry "Already set" and keeps its own; the placeholder selectors are not merged into it. The
  phrase list is fixed in the entry (the old list's defaults); edit the selectors with Edit options. Copy split by an
  element (`Lorem <b>ipsum</b>`) is missed, as before.
- **Raw values**: Stylelint reports one finding per declaration (the first raw value), not one per value; values inside a
  function (`calc(1rem + 2px)`, `clamp()`) pass, where the old check flagged them; the old Settings (properties that need
  variables, widths and heights, em/%/vw switches, raw values that are fine) are now the rule's options (Edit options),
  starting from the old defaults (em, 1, 1px, 0 in any unit and 100% are fine). The "Use variable" fix and the review
  window are gone: Stylelint has no fix that picks a variable.
- **Raw colors and px**: `function-disallowed-list` flags `rgb(var(--r) 0 0)` too, and a var() fallback with a raw
  color; `unit-disallowed-list` flags px inside a var() fallback and `1px` outside borders and outlines (the old check
  let 1px through everywhere). rem outside variables (off by default) has no recommended entry.
- **Fix buttons**: the built-in fixes for these checks (add lang, add width and height, set tabindex, iframe title, use
  variable) are gone; ESLint and Stylelint show where, and the person fixes it.

## Running the tools

- The project's own binaries only: the package's `bin` entry from its own `node_modules` (the workspace root counts),
  run under the resolved Node with the project as working directory. Never one bundled in Stacki.
- Output is read as it streams and is not capped: every finding is reported (AGENTS.md rule 11). A run has the deadline
  the caller passes (1 s to 30 min, `LINT_AUDITS_LIMITS`), after which its process tree is stopped (`timeout`).
- Never two runs of one tool at once per project: a new run stops the one before; an answer for a run that is no longer
  the newest is dropped (`cancelled`), like `useAuditRunner`. `lintAudits:cancel` stops one.
- ESLint: `eslint --format json-with-metadata .` (or `--no-warn-ignored <file>`); exit 0 and 1 are reports, 2 a failure.
- Stylelint: `stylelint "**/*.{css,pcss,scss,sass,less,astro,html,vue,svelte}" --ignore-pattern dist/** …
  --formatter json --output-file <temp> --allow-empty-input` (Stylelint 16+ prints reports to stderr); exit 0 and 2 are
  reports.
- Lighthouse CI: `lhci autorun` as the project configured it; on demand only, never on save; needs Chrome (`needs-chrome`
  otherwise); measures pages, so a one-file scope is refused. Its results are read only if written by this run.
- Reading effective rules: `eslint --print-config` and `stylelint --print-config` for stand-in files
  (`src/pages/index.astro`, `src/scripts/index.js`, `.ts`, `src/styles/global.css`; the tools accept paths that do not
  exist). ESLint's descriptions come from a short script run with the project's Node that asks ESLint's own API
  (`calculateConfigForFile`, each rule's `meta`). A Lighthouse CI config written as code is loaded by the project's Node
  the way `lhci` loads it. Stacki never parses a config written as code to read rules.

## Changing audits

Operations (`LintOperation`): `add-recommended` (with `severities`, the chosen severity of some of its ids), `set-severity`,
`set-options`, `add-rule` (a custom rule), `remove-rule`, `set-name` (above, "In Settings"), `install`, `set-build-gate` (above, "When the site builds"). Each is a dry run first (`lintAudits:plan`: the files and their changed lines, what was skipped,
the wiring and install plans; nothing written), then applied only as the very plan the person saw (`lintAudits:apply` with
the plan's digest and the revision it was made against; `plan-changed` / `changed` otherwise), written as one step
through the app's text-step machinery (`electron/project/changeSteps/textSteps.ts`, the one Settings > Config, Site and
Redirects use: each file only while it still holds what was read, read back after, put back on a part failure) and undone
or redone as one step (`lintAudits:revert { token, direction }`, 32 kept in memory). The CLI's own journal (`stacki undo`)
is for `.stacki` settings files written by the CLI; these changes are Desktop's, like the Settings screens'.

Where a change goes:

- A rule set in a JSON or YAML config, or in package.json (`eslintConfig`, `stylelint`), is edited in place through the
  app's span editors (`electron/content/formats/json.ts`, `yaml.ts`): only that rule's value changes; key order,
  indentation, comments and every other key stay byte for byte.
- A rule set in a config written as code (or a preset it loads) is never rewritten: `set-in-code`.
- A new rule goes into **Stacki's include file** for ESLint flat configs (`eslint.stacki.json` with its loader
  `eslint.stacki.mjs`, which imports the plugins the rules name by ESLint's naming convention and spreads
  `eslint-plugin-astro`'s `configs.base` so `.astro` files parse), for Stylelint (`stylelint.stacki.json`: rules, the
  plugins they need, and a `customSyntax: postcss-html` override for `.astro`/`.html`), and for a Lighthouse CI config
  written as code (`lighthouserc.stacki.json`). It goes in place for a Lighthouse CI data config and a legacy `.eslintrc`
  data config (only rules whose plugin that config already loads; otherwise `unsupported`).
- No config at all: Stacki creates `eslint.config.mjs` (`export default [...stackiAudits]`), `.stylelintrc.json`
  (`extends` the include) or `lighthouserc.json` (the assertions).

### TypeScript and generated folders

An ordinary TypeScript Astro project reads without one parse error, and nothing generated is ever linted. Proven with a
real ESLint 10.16.0 run (fixtures `eslint-typescript-report.json`, `eslint-old-setup-report.json`) on a probe holding an
.astro frontmatter with `import type`, `interface Props` and `as Props`, a .ts, a .tsx, a `declare module` .d.ts,
Astro's `.astro/content.d.ts`, a `.stacki/canvas/<uuid>.astro` and `dist/`.

- **The TypeScript parser.** Every recommended entry that reads .astro files needs `@typescript-eslint/parser` and
  `typescript`, so they install with it. eslint-plugin-astro finds the parser by itself for .astro frontmatter; the
  loader gives it to `.ts`, `.tsx`, `.mts` and `.cts` files. It is imported tolerantly (`await import(…)` that answers
  undefined), so a JavaScript-only project, or one set up before the parser was recommended, still loads: there, .ts
  files are simply not linted. Syntax only: no `parserOptions.project`, so no tsconfig is needed.
- **Generated folders** (`shared/properties/lintAudits/lintGenerated.ts`): `.astro/`, `dist/`, `node_modules/`, all of
  `.stacki/` (Stacki's own canvas pages, previews and caches), `.vercel/`, `.netlify/`, `.output/`. Kept out three ways:
  the loader's global `ignores` (ESLint merges it with the project's own), `ignoreFiles` in `stylelint.stacki.json`
  (merged with any globs already there, never replaced) and Stylelint's `--ignore-pattern`, and a report's findings in
  them are dropped when it is read, so a project whose config predates this never shows them either.
- **A file a tool could not read** (ESLint's fatal parse error, Stylelint's CSS syntax error) is one row, "File couldn't
  be read", with why in the (i) ("ESLint could not read this file. It is usually a syntax mistake, or a language
  feature ESLint is not set up for."), no rule id and no Turn off; each file still opens at its line.
- **Before this** (the owner's report): `.astro/content.d.ts:1:9` and `.astro` frontmatters at `2:13` were parse errors,
  and `.stacki/canvas/*.astro` listed accessibility findings. An older setup is used as it is (owner's decision: a
  project with its own setup is never nagged to update it). Generated folders stay out through `--ignore-pattern` and
  the report filter above; Stacki's next change to its include rewrites its files as this version writes them. What an
  older setup may still miss: an ESLint loader without the TypeScript parser can report `.ts` files as unreadable, and a
  Stylelint include without the `postcss-html` override (or with it but the package not installed) cannot read the
  `<style>` blocks of `.astro`/`.html` files; those show as "File couldn't be read" rows or as the run's error toast.

### Needs wiring

A config written as code does not read Stacki's include until one or two lines are added. The plan returns them as
`wiring`: the snippet, the file, and (`mode: 'apply'`) the change as a diff. An apply without `wiring: 'approved'` writes
only Stacki's own files and leaves the config untouched (state `needs-wiring`); with it, the lines are added in the same
step:

- ESLint: `import stackiAudits from './eslint.stacki.mjs';` (or `require(…).default` in CommonJS) after the last import,
  and `...stackiAudits` last in the exported list (`export default [...]`, `defineConfig([...])`, or `stackiAudits` as the
  last argument of `tseslint.config(...)`).
- Stylelint: `'./stylelint.stacki.json'` last in `extends`, or `extends: ['./stylelint.stacki.json']` first in the
  exported object. A data config gets the same entry by a key edit.
- Lighthouse CI: an import or require of `lighthouserc.stacki.json` and `...stackiLighthouse.ci.assert.assertions` first
  in `ci.assert.assertions`, so the person's own assertions win.

Any other shape (a config built by a function, `extends` as one string) is `mode: 'manual'`: the person adds the lines.
TypeScript's parser only finds where the lines go; it never reads a rule.

## Installing

Never silent. A tool that is not installed reports its plan; `install { recommendedIds }` plans the tool plus the packages
those entries need, at their pinned exact versions, as dev dependencies, with the command the project's own package
manager would run. It runs only on apply, through the app's one safe installer (`packageInstaller.ts`: install scripts
blocked, package.json and lockfiles put back on failure), and Desktop's preview hears it as Stacki's own install.

The tools' marks (ESLint, Stylelint, Lighthouse) are vendored from simple-icons (CC0-1.0) in `LintToolLogo.tsx`: the one
owner-approved exception to "every icon comes from the Central set", and only for these three. They show beside the
tool's name in the panel's tool rows, the picker and the review, aria-hidden since the name is beside them.

## What is verified, and what is not

- ESLint output shapes were captured from ESLint 10.16.0 (`test/fixtures/lintAudits/outputs/eslint-*.json`), and real
  ESLint and Stylelint runs with eslint-plugin-astro, the jsx-a11y fork, the TypeScript parser, postcss-html and the
  strict-value plugin are kept as fixtures (above, "Built-in checks that moved"). Lighthouse CI outputs are hand-written
  from their documented types (Lighthouse CI 0.16 assertion results, a Lighthouse 13 report); Lighthouse audit ids were
  checked against Lighthouse 13.6.0's default config.
- Oxlint outputs were captured from Oxlint 1.97.0 on a probe project (`oxlint-report.json`, `oxlint-print-config.json`,
  `oxlint-rules.json`), and the service was run once against real installs in temporary projects: plain `oxlint` 1.97.0
  (`.oxlintrc.json` with comments; generated folders skipped) and `vp lint` from vite-plus 1.9.0 (a literal `lint` block in
  `vite.config.ts`). Not verified: pnpm or Yarn layouts of vite-plus (only npm's), and Oxlint's type-aware rules.
- Not verified here: a real Lighthouse CI run (it needs Chrome); that `require()` of `eslint.stacki.mjs`
  from a CommonJS config works on every Node the project might use (it needs Node 22.12+, which eslint-plugin-astro 3
  requires anyway).
