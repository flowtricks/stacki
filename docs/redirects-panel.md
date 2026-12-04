# Redirects panel: audit and redesign

Settings > Redirects (arrow icon, ⌥L). How the list is stored and checked is in [redirects.md](redirects.md); this
page is the design audit of 2026-12-03 and what changed.

## What it did before

- Stored where it fits the site: `public/_redirects` for Cloudflare and Netlify (or when the file exists), else
  astro.config's `redirects`. Other hosting files (vercel.json, netlify.toml, .htaccess) listed read-only.
- A list of two-line cards (old → new, a "Permanent"/"Temporary" pill on every row, problem pills), a wide blue
  "Add a redirect" button, chips for "Real redirects", "Also in N files" and "Forwarding pages".
- Add, edit and remove each went through a "Review changes" window of file lines; remove had no undo but the app's.
- Checks: loop, chain, duplicate, hides a page, no page there, ending slash, capital letters.
- A page rename or delete in Page settings offered "Add redirect" in a toast (kept, reused).

## What was confusing

- It opened on where the file is kept, not on what a redirect is for.
- Every row carried a status pill, so the list was busy and the real problems did not stand out.
- A review of raw file lines before every small change: developer language, and a second step for nothing.
- Problems said what was wrong but not what to do, and offered no fix.
- "301"/"302" in labels with no explanation; no word on patterns (`*`, `:splat`, `[slug]`), query strings or order.
- Addresses wrapped onto several lines in a narrow panel.

## What was missing

- Search, paste many at once, a way to see where an address ends up.
- Fixing a problem in one press; Undo in the toast; reordering where order matters (`_redirects`).
- A page chooser for the new address; a check while typing (missing `/`, a page it would hide).
- An empty state that says what redirects are for.
- After the Config screen dropped its "Redirects" row (refactor/settings-one-home), this panel is the only home of
  Astro's `redirects`; Astro's other redirect option, `build.redirects`, needed a way there.

## What changed

- **Lead:** "Send visitors from one page to another", its "?" on why redirects matter (old links, search ranking).
- **List:** one 28px line per redirect, addresses ellipsized with the full address as the tip; a mark only when it
  matters, in a fixed slot so arrows line up: warning (problem), clock (temporary), lock (kept as written).
- **Problems:** the warning's tip says what is wrong and the fix; pressing it fixes it (chain → point at the end,
  ending slash or capitals → the right address, duplicate or hidden page → remove; loop or missing page → the window).
- **Edit in place:** press an address to change it in the row; the pencil opens the window; the bin removes at once,
  with Undo in the toast (the app's own history step, so ⌘Z and the toast agree).
- **Order:** in `_redirects` (first match wins) rows drag with the app's blue insertion line; "First match wins" and
  its "?" sit under the list. astro.config's rows do not drag: Astro orders its routes itself.
- **Window (add/edit):** Old address (with "?" on patterns, and on query strings once a `?` is typed), New address
  as Page (searchable page chooser) or Address (path, pattern or https link), Type as Permanent or Temporary with a
  "?". Problems are checked as typed and shown as a warning mark on the label; a missing `/` is one press to fix.
- **Import a list** (⋯ menu): paste lines or CSV; each line is read as it is pasted, skipped lines say why; one step,
  one Undo. **Test an address** (⋯ menu): the visit traced through every redirect to a page, another site, no page or
  a loop, with a "?" on what 301/302/307/308 mean.
- **Astro redirect options** (⋯ menu) opens Config at Build, where `build.redirects` lives.
- **Chips** only when something needs a look: "Forwarding pages" (only once there are redirects), "Look only".
- **Empty state:** one card, icon, "No redirects yet", one sentence, one blue "Add redirect".
- **No caps:** a list is never cut, by count or size; it is read in one pass, checked one visit a rule, and past 300
  rows drawn a window at a time (`useVirtualRows.ts`), so a 40,000-line `_redirects` opens, scrolls and searches at once.

## Shared changes

- `src/ui/HelpTip.tsx` from refactor/robots-visitors-layout (the Props panel's "?").
- `src/ui/MoreMenu.tsx`: optional `tooltip="custom"`, the button's name in the app's tooltip instead of `title`.
- `src/lib/redirectsHost.ts`: `undo` and `openAstroOptions`, passed from AppShell through DesktopSettings.

## Checks that hold it

- `test/renderer/redirects/redirectsPanel.test.js`: 280/322/380px layout, help completeness against
  `src/features/redirects/redirectHelp.ts`, no `title`, no borders, AA contrast, search, the three windows.
  `REDIRECTS_SHOTS=<folder>` keeps screenshots.
- `test/shared/properties/redirects/{redirectMatch,redirectImport,redirectChecks,redirectsFile}.test.ts`,
  `test/electron/project/redirects/redirectsService.test.ts`.

## Not verified

- The app has one (dark) theme, so there is no light screenshot.
- Drag reordering is covered by the service test (the move) and the shared reorder hook, not by a pointer drag in
  the probe.
