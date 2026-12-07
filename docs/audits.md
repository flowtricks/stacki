# Audits

What the Audits panel checks, what each setting changes, and when results refresh. Keep this page true when a check, a
setting or a refresh path changes. Audits only read the project; a fix button edits only what its gesture owns (one
attribute, one token), never a selector or its scoping.

The audits a project keeps in its own ESLint, Stylelint and Lighthouse CI list in the same panel, beside these, each tagged
with its tool; Settings → Audits has a tab per tool. docs/lint-audits.md ("In the panel", "In Settings") describes them.

Most of Stacki's own checks moved there (owner's decision, 2026-12-06): every check a lint rule or a Lighthouse audit covers
in substance is now a recommended audit of that tool, and the built-in is gone. docs/lint-audits.md, "Built-in checks that
moved", lists each one, the rule that replaced it, the real run that proves it fires, and what differs. What stays below is
what no lint tool can see: page-wide and site-wide state, the rendered page, Stacki's own conventions.

## Where findings come from

| Source | What it reads | Code |
|---|---|---|
| Static | Every `.astro` file in scope: markup and `<style>` blocks | `shared/page/auditStatic.ts` |
| Rendered | Each route as the dev server serves it, while it runs | `shared/page/auditRendered.ts` |
| Site | Config and `public/`: sitemap, robots, favicon, 404, analytics, social image | `shared/page/auditSite.ts` |
| Measured | Speed, on demand, in a hidden window against the dev server (the score bar, and offscreen images) | `shared/page/auditPerformance.ts` |

## Checks

The ids, titles, priorities and reasons live in `shared/page/auditFindings.ts` (`AUDIT_CHECKS`). Each stays built in for a
reason no lint tool covers:

| Check | Why it stays built in |
|---|---|
| Decorative image has alt (`img-decorative`) | An image marked decorative (role, aria-hidden, a decorative class) with alt text: no ESLint, Stylelint or Lighthouse 13 rule judges it |
| Missing or extra h1 (`h1-count`) | Counted across the rendered page, layouts and components together; ESLint sees one file |
| Duplicate id (`duplicate-id`) | Ids a loop repeats, and ids repeated across components on the rendered page; Lighthouse's `duplicate-id-aria` only covers ARIA-referenced ids |
| Autoplaying video (`video-autoplay`) | No rule in eslint-plugin-astro's jsx-a11y set or Lighthouse 13 flags autoplay without muted or controls |
| Duplicate title, duplicate description (`title-duplicate`, `description-duplicate`) | Compared across pages |
| Description too short or too long (`description-short`, `description-long`) | Lighthouse only checks that a description exists |
| Canonical link (`canonical`) | Flags a missing canonical; Lighthouse's `canonical` only validates one that is there |
| Missing social tags (`social-tags`), no structured data (`structured-data`) | No lint rule or Lighthouse 13 audit |
| Broken link (`link-broken`) | Resolved against the project's routes and files, across pages and components |
| No sitemap, no robots.txt (`sitemap`, `robots`), launch checks (`launch-favicon`, `launch-404`, `launch-social-image`, `launch-analytics`) | Site files and config, not one page's markup |
| New tab without noopener (`link-noopener`) | Lighthouse 13 removed its audit; the installed ESLint plugins have no rule |
| Style block not global, global styles outside `@layer` (`style-global`, `style-layer`) | Stacki's own conventions; Stylelint cannot see `is:global`, and no core rule requires `@layer` |
| Eager offscreen image (`perf-lazy`) | Lighthouse 13 removed `offscreen-images`; the measured pass still sees it |

## Settings (`.stacki/audits.json`, per project, tracked)

Settings → Audits opens on its **Stacki** tab, which holds everything below; the ESLint, Stylelint and Lighthouse tabs
manage the project's own tools (docs/lint-audits.md, "In Settings").

| Setting | On | Off |
|---|---|---|
| A check's switch | Its findings show | Its findings are dropped, measured ones included |
| A check's priority | Its findings sort under that priority | Default priority |

The tab opens with one line saying where the checks a code tool runs are now (the ESLint, Stylelint and Lighthouse tabs).

**Retired settings.** The design-token rules (`tokens`: raw colours, px, rem, properties that need variables, raw values
that are fine, widths and heights, allowed units) and the placeholder phrases (`placeholders`) belonged to checks that
moved to Stylelint and ESLint. A file that holds them reads as before, nothing reads them, and every save writes them back
exactly as written; nothing is said about them, since the recommended audits replace them whole. A switch or an ignore
saved for a check that moved (`checks.token-value`, an ignored `img-alt` finding) is kept the same way; an ignore whose
finding is gone stays removable in the Ignored list.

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
- when a setting changes in Settings, on Re-audit, and after a fix (all reads are dropped);
- every run reads `.stacki/audits.json` again, so a change made outside Stacki (`stacki config set`, a pull) applies.

Measured speed findings are kept until the next measurement; the check switches and priorities apply to them when they are
read, so turning a speed check off hides its findings at once.

## Known gaps

- Studio has no Audits panel; Settings → Audits and the panel are Desktop only.
