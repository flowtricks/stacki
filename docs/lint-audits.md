# Lint audits: the project's own ESLint, Stylelint and Lighthouse CI

The Audits panel runs Stacki's own checks (docs/audits.md). It also shows and manages the audits a project already keeps
in its own tooling, so a project built outside Stacki keeps its audits and designers can manage them visually:

| Tool | What it checks | How Stacki reads it |
|---|---|---|
| ESLint | Markup accessibility in `.astro` (eslint-plugin-astro), code rules | `eslint --format json-with-metadata`, `--print-config`, rule meta from ESLint's API |
| Stylelint | CSS and design tokens, `.astro` `<style>` blocks through postcss-html | `stylelint --formatter json --output-file`, `--print-config` |
| Lighthouse CI | Speed, accessibility, SEO and best-practice assertions on built pages | `lhci autorun`, `.lighthouseci/assertion-results.json` and the reports beside it |

This phase is the main-process contract only; the panel UI builds on it. Stacki's built-in checks and
`.stacki/audits.json` custom audits are unchanged and shown beside these. Studio (hosted) has no Audits panel: Desktop only.

Code: contract `shared/properties/lintAudits/`, channels `shared/ipc/lintAuditsChannels.ts`, main
`electron/project/lintAudits/`, config text edits `electron/properties/lintAudits/lintConfigText.ts`, handlers
`electron/handlers/lintAuditsHandlers.ts`. Contract details: docs/contracts.md, "Lint audits".

## What the panel will show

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
| droplet | color, colour, hex, hsl, hsla, rgb, rgba, swatch, palette, oklch, oklab |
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

Every recommended audit resolves by a word (a test holds this). The icons are the panel's existing set (the same as
custom audits); no new icon was added in this phase.

## Recommended audits

`shared/properties/lintAudits/lintRecommended.ts` is the one catalog: each entry is a rule verified to exist in the pinned
version, a plain title, one sentence on why it matters, the entry it writes, and the packages it needs. Each is addable
alone (no two share a rule id). "Add recommended audits" adds the ones the person picks; a rule the project already sets,
at any severity, is reported `already-set` and skipped, never replaced.

Pinned versions (checked 2026-12-06): ESLint 10.16.0, eslint-plugin-astro 3.2.3, eslint-plugin-jsx-a11y-x 0.2.1 (the
fork with ESLint 10 support; eslint-plugin-jsx-a11y 6.10.2 declares ESLint 9 at most, and eslint-plugin-astro's accessibility
rules accept either), Stylelint 18.2.0, postcss-html 2.0.1, stylelint-declaration-strict-value 1.13.0, @lhci/cli 0.16.1
(Lighthouse 13.6.0).

- **ESLint** (accessibility in `.astro` through `astro/jsx-a11y/*`): alt text, anchor content, anchor validity, heading
  content, iframe title, no positive tabindex, real ARIA attributes and roles, roles with their required props, no
  autofocus, page language and valid language codes, nothing focusable inside `aria-hidden`, labels tied to fields, video
  captions, no redundant roles, no tab stops on static elements, clicks with key events, no marquee/blink, table `scope`;
  `astro/no-set-html-directive`, `astro/no-conflict-set-directives`; core `no-alert` (custom dialogs only), `no-debugger`,
  `no-eval`, `no-console`.
- **Stylelint**: no hex colours (`color-no-hex`), no raw colour functions (`function-disallowed-list`), no named colours,
  spacing and type sizes from variables (`scale-unlimited/declaration-strict-value`), z-index from variables
  (`declaration-property-value-allowed-list`), no `!important`, no duplicate properties or selectors, no id selectors,
  fonts with a generic fallback, no vendor prefixes, nesting at most 3 deep.
- **Lighthouse CI** (Lighthouse 13 ids): performance, accessibility, SEO and best-practices scores of 0.9; largest
  contentful paint 2.5 s, layout shift 0.1, total blocking time 200 ms, page weight 1.6 MB, `render-blocking-insight`,
  `image-delivery-insight`, `font-display-insight`, `unused-javascript`, `third-parties-insight`, `meta-description`,
  `document-title`, `link-text`, `image-alt`, `color-contrast`, `is-crawlable`, `canonical`, `meta-viewport`.
- **Dropped** because the pinned version does not have them: Lighthouse 13 removed `render-blocking-resources`,
  `uses-responsive-images`, `modern-image-formats`, `offscreen-images`, `font-display`, `third-party-summary` (replaced by
  the insight audits above) and has no `viewport` (it is `meta-viewport`). eslint-plugin-astro has no button-content rule;
  `control-has-associated-label` covers it but is noisy, so it is left out. `astro/no-unused-css-selector` is left out: it
  flags selectors used only through `is:global` and components, which Stacki's projects rely on.

## Coverage against the built-in checks

| Built-in area | Covered by | Not covered (keep the built-in) |
|---|---|---|
| Accessibility (markup) | ESLint astro/jsx-a11y rules; Lighthouse accessibility audits on the rendered page | skipped heading levels, one h1, duplicate ids in source, hidden but focusable across components |
| Design tokens | Stylelint rules above | "style block not global", "global styles outside `@layer`", the token settings' exact semantics |
| Speed | Lighthouse CI (needs Chrome, on demand only) | — |
| SEO and launch | Lighthouse SEO audits (title, description, canonical, crawlable, link text) | site files (sitemap, robots.txt, favicon, 404, analytics, social image), cross-page duplicate titles and descriptions, description length, social tags, structured data validity, broken links |
| Placeholders | — | placeholder text and images |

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

Operations (`LintOperation`): `add-recommended`, `set-severity`, `set-options`, `add-rule` (a custom rule),
`remove-rule`, `install`. Each is a dry run first (`lintAudits:plan`: the files and their changed lines, what was skipped,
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

## What is verified, and what is not

- ESLint output shapes were captured from ESLint 10.16.0 (`test/fixtures/lintAudits/outputs/eslint-*.json`); Stylelint and
  Lighthouse CI outputs are hand-written from their documented types (Stylelint 18 `LintResult`, Lighthouse CI 0.16
  assertion results, a Lighthouse 13 report). Rule names were checked against each pinned package's docs and the npm
  registry, not by installing the plugins.
- Not verified here: a real Stylelint, eslint-plugin-astro or Lighthouse CI run; that `require()` of `eslint.stacki.mjs`
  from a CommonJS config works on every Node the project might use (it needs Node 22.12+, which eslint-plugin-astro 3
  requires anyway).
