# Audits

What the Audits panel checks, what each setting changes, and when results refresh. Keep this page true when a check, a
setting or a refresh path changes. Audits only read the project; a fix button edits only what its gesture owns (one
attribute, one token), never a selector or its scoping.

The audits a project keeps in its own ESLint, Stylelint and Lighthouse CI list in the same panel, beside these, each tagged
with its tool; Settings → Audits has a tab per tool. docs/lint-audits.md ("In the panel", "In Settings") describes them.

## Where findings come from

| Source | What it reads | Code |
|---|---|---|
| Static | Every `.astro` file in scope: markup, `<style>` blocks, inline `style=""` | `shared/page/auditStatic.ts` |
| Stylesheets | The project's own `.css` files (not `node_modules`, `dist`, `.astro`, `.stacki`), on the Site scope | `src/features/audits/auditRunner.ts` `stylesheetFindings` |
| Rendered | Each route as the dev server serves it, while it runs | `shared/page/auditRendered.ts` |
| Site | Config, `public/`, constants: sitemap, robots, favicon, 404, analytics, social image | `shared/page/auditSite.ts` |
| Measured | Speed, on demand, in a hidden window against the dev server | `shared/page/auditPerformance.ts` |

## Checks

The ids, titles, priorities and reasons live in `shared/page/auditFindings.ts` (`AUDIT_CHECKS`).

- **Accessibility**: missing alt, decorative image with alt, unnamed link or button, unlabelled icon button or field, skipped
  heading level, missing or extra h1, missing `lang`, duplicate id, invalid role, hidden but focusable (an element written
  `aria-hidden="true"` that takes focus, or a focusable element inside one), positive tabindex, autoplaying video, low
  contrast, untitled iframe.
- **SEO and launch**: missing or duplicate title and description, description length, canonical, social tags, noindex, image
  without size, large image, broken link, vague link text, new tab without noopener, structured data, sitemap, robots.txt,
  favicon, 404 page, social image, analytics.
- **Placeholders**: placeholder text (the phrases in Settings) and placeholder images.
- **Design tokens**: raw colour, raw value, unit outside a variable, style block not global, global styles outside `@layer`.
- **Speed**: largest paint, layout shift, long tasks, page weight, render-blocking resources, oversized or old-format images,
  eager offscreen images, largest image not prioritised, font without `font-display`, third-party scripts.

## Raw values (Design tokens)

`shared/page/auditTokens.ts` `lintCss` reads declarations only (property, colon, value), never a selector.

- **Never flagged**: custom property definitions (`--x: 1rem`), anything inside `var(…)` (fallbacks too), keywords, zero in any
  unit, `1` and `1px`, unitless factors inside `calc()`, anything inside `url(…)` or a quoted string, comments, a colour
  function built from a variable (`rgb(var(--r) 0 0)`), and the values in **Raw values that are fine**.
- **Raw colour**: hex, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` outside variables.
- **Raw value**: any number with a unit in a property listed under **Properties that need variables** (`padding*` covers every
  padding), plus widths and heights when **Flag widths and heights** is on.
- **Unit outside a variable**: px anywhere when **Flag px** is on; rem anywhere when **Flag rem outside variables** is on.
- Units and colour functions match without case (`12PX` is px). Every nesting level is read: `@layer`, `@media`, `@supports`,
  `@container`, nested rules, and declarations after a nested rule.

## Settings (`.stacki/audits.json`, per project, tracked)

Settings → Audits opens on its **Stacki** tab, which holds everything below; the ESLint, Stylelint and Lighthouse tabs
manage the project's own tools (docs/lint-audits.md, "In Settings").

| Setting | On | Off |
|---|---|---|
| A check's switch | Its findings show | Its findings are dropped, measured ones included |
| A check's priority | Its findings sort under that priority | Default priority |
| Raw colours | Colours outside variables are flagged | Colours are fine |
| Flag px | px outside variables is flagged on every property | px is only judged on listed properties |
| Flag rem outside variables | rem outside variables is flagged on every property | rem is only judged on listed properties |
| Flag widths and heights | Raw widths and heights are flagged | They are fine as written |
| Flag em / % / vw… / ch, ex | That unit in a listed property needs a variable | That unit is fine as written everywhere (`allowedUnits`) |
| Properties that need variables | — | — |
| Raw values that are fine | — | — |
| Phrases | Copy that matches is placeholder text | — |

**Defaults:** em is allowed (Flag em is Off); %, viewport units and ch/ex are flagged. A file without `allowedUnits` gets
the default; Flag em On writes `allowedUnits: []`, which wins over it. Only a list equal to the default is left out of the file.

Each unit switch's description says what it does as it is set now ("On: …" or "Off: …"). The panel's **Allow … values**
(a Raw value rule's ⋯) writes the same `allowedUnits` field and offers Undo.

## Adding and turning off audits (the panel)

- **Add audit**: a secondary fill button at the end of the list (not the blue primary; adding is offered, not the panel's main
  action), shown while the project's own tools have a recommended audit to add. It opens their recommended audits
  (docs/lint-audits.md); the header ⋯ offers the same as **Recommended audits…**. Code: `src/features/audits/AddAuditButton.tsx`.
- **Turn off**: every rule's ⋯ offers it (a rule whose ⋯ holds nothing else shows it on hover and keyboard focus, so the count
  keeps the row's end). The row slides out (at once under reduced motion), one write sets `checks.<id>.enabled: false`, and a
  toast offers Undo.
- **Only active audits list**: a turned-off check's findings leave the list and the header count at once, before the next run
  (`src/features/audits/auditSwitches.ts` `activeFindings`).
- **Turned off (N)**: a collapsed group at the bottom of the list, hidden when nothing is off. Its disclosure is a button with
  `aria-expanded`, `aria-controls` and the count in its name; open or closed is remembered per project (local storage, like the
  category). Each row has the check's switch to turn it back on (one write, then a re-audit). Code:
  `src/features/audits/TurnedOffGroup.tsx`.

## Custom audits (retired)

An older Stacki let a project write its own regular-expression audits under `customAudits` in `.stacki/audits.json`, with an
editor in the panel and `stacki audits` commands. They are gone: the project's own ESLint, Stylelint and Lighthouse CI audits
replace them (docs/lint-audits.md). A file that still holds the field is not changed or deleted: it reads as before, every
save writes the field back exactly as it was, and nothing runs it. The Audits panel and Settings → Audits say so once per
project per session, as an info toast (`src/features/audits/retiredCustomAudits.ts`).

## When results refresh

`src/features/audits/useAuditRunner.ts` runs the audit, debounced, never two at once (a late answer from an older run is dropped):

- when the project, the scope (Site / This page), the open file or the scan (pages added, removed, renamed) changes;
- when the open page saves, and on undo or redo (its checksum moves), using the editor's unsaved text for the open file;
- when files change on disk (only the named files are read again);
- when a setting changes in Settings or from the panel, on Re-audit, and after a fix (all reads are dropped);
- every run reads `.stacki/audits.json` again, so a change made outside Stacki (`stacki config set`, a pull) applies.

Measured speed findings are kept until the next measurement; the check switches and priorities apply to them when they are
read, so turning a speed check off hides its findings at once.

## Known gaps

- A declaration inside `@media` nested in a rule (`.a { @media (…) { padding: 2em } }`) is listed under the at-rule
  (`@media (…)`), not `.a`.
- Studio has no Audits panel; Settings → Audits and the panel are Desktop only.
