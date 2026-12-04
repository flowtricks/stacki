# Redirects

Settings > Redirects (⌥L), in Desktop: old addresses that send visitors to new ones, as a list (old address, new
address, permanent 301 or temporary 302) with the `{}` code view. Owner-approved addendum to stage 2 of the fonts,
site settings and packages plan (2026-12-01). The panel's design, audit and help rules: [redirects-panel.md](redirects-panel.md).
It is the only home of Astro's `redirects` option (Config no longer lists it); `build.redirects` is one menu row away.

## Where the list is kept

| The site | The list is saved in | What visitors get |
|---|---|---|
| Publishes to Cloudflare (Pages or Workers: publishing settings, a destination, a Wrangler file or `@astrojs/cloudflare`, the robots.txt editor's rule) | `public/_redirects` | Real 301/302 from the host |
| Publishes to Netlify (publishing settings) | `public/_redirects` | Real 301/302 from the host |
| Already has `public/_redirects` | that file | Real redirects on hosts that read it |
| Anything else | astro.config's `redirects` | With a Cloudflare, Netlify or Vercel adapter, host redirects; without one, forwarding pages |

Netlify is a decision beyond the addendum's wording: it reads the same `_redirects` file with real status codes.

**Verified with Astro 7.4.13** (`test/electron/project/siteSettings/siteSettingsBuild.test.ts`): a static build
with no adapter writes each config redirect as `old/index.html` with `<meta http-equiv="refresh">` (0 seconds for
301, 2 for 302), `noindex` and a canonical link; it is not a true 301. The screen says so in the "Forwarding pages"
tip. A `public/_redirects` file is copied to the build unchanged.

## Reading

- `_redirects` (`shared/properties/redirects/redirectsFile.ts`) is read line by line and tolerantly: comments,
  blank lines, splats (`*`, `:splat`), placeholders, status codes, Netlify's force mark (`301!`), query matching
  (`/store id=:id …`), conditions (`Country=fr`) and full-URL sources. A line it cannot read is kept byte for byte.
  Only a plain rule (two addresses, 301 or 302) is edited; others show why in a tip ("Has conditions",
  "Always applies", "Other type", …).
- astro.config's `redirects` is read entry by entry (`electron/project/astroConfig/configRedirects.ts`); a spread,
  a computed key or a value that is code makes the entry or the whole object read-only.
- vercel.json, netlify.toml and `public/.htaccess` (and astro.config beside a `_redirects` list) are listed
  read-only under "Also in …", with "Open as code".

## Checks

Per rule, as a warning mark whose tip explains it and names the fix (`redirectChecks.ts`, `redirectFixes.ts`):
**Loop** (directly or through other rules; a chain past 64 steps counts), **Chained** (lands on another redirect; the
tip names where the chain finally lands), **Duplicate** (the host's winner kept: first in `_redirects`, last in the
config object), **Hides a page**, **No page there** (an address a pattern page like `/blog/[slug]` makes counts as a
page), **Ending slash** (against `trailingSlash`) and **Capital letters**. Pressing the mark fixes it where one edit can;
a loop or a missing page opens the window. Rules kept as written only take part in loops, chains and duplicates. The
add window runs the same checks on the typed redirect, plus a missing leading `/`.

## Writes

Each add, change, remove, paste (`add-many`, every rule or none) or move (`_redirects` only) is written at once as
one step, only while the file holds what was read, and read back: each rule must read as asked and every other rule
as it did. The toast after it has Undo, which runs the app's own history step. The first rule creates
`public/_redirects`; its undo removes the file only while it holds what was written. Nothing caps a person's list: `_redirects` and
the hosting files beside it are read whole, however large, in one pass; every check walks each rule once and every
loop is bounded by the list itself; the screen draws only the rows in view once a list passes 300 (a 2 MB,
40,000-line file reads and checks in about 0.2 s, `redirectsService.test.ts`). A typed address is refused past 2,048
characters, the most a host serves. astro.config is read by the shared site model, which keeps its own size bound.

## Renamed and deleted pages

After Page settings renames a page, or deletes one that links point at, a toast offers "Add redirect"
(`src/app/shell/redirectOffer.ts`). Taking it opens Settings > Redirects with the add window filled in
(`src/lib/redirectDraft.ts`); nothing is written until the person saves. Dynamic routes and the
homepage are not offered. The address is the route without a base path.

## Who may do what

`panel:siteSettings` shows the screen. A `_redirects` edit needs only that; an astro.config edit and the `{}` view
also need `code:edit`.

## Not verified

Cloudflare's and Netlify's trailing-slash matching against the "Ending slash" tag; the `_redirects` behaviour of a
site published with a base path (old addresses are written as typed); Vercel's adapter output for config
redirects; the owner's own projects.
