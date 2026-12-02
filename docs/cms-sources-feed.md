# CMS source: a blog or news feed (RSS or Atom)

A feed's posts as a read-only content collection. Stacki writes the loader into the site, so the built site
reads the feed with no Stacki and no dependency but Astro. Stage S5 of the CMS sources plan; the owner's
decisions apply: read-only, a hand-written bounded parser shared by Stacki and the site, post HTML kept as plain
text only (v1), keep the last good data, no `localhost` or `http` feeds.

## What the person does

| Step | What they see |
| --- | --- |
| Add source… → **Blog or news feed (RSS)** (Desktop only) | One field: "Feed or website address" and **Find feed**. A bare `example.com` is fine (https is added) |
| A website's address | Its `<link rel="alternate">` feeds in a Dropdown (title, address, RSS/Atom) |
| A feed | The first posts as plain text with their page addresses; **Page addresses from** (Post link, Post ID, Post title; the one that gives every post its own address is marked Suggested); **Posts to keep** (10, 25, 50, 100, 200; default 50); **Save a copy in the site** (on); the collection name from the feed's title |
| Review changes | `src/content.config.ts`, `src/loaders/stacki-feed.ts`, and with the copy on `src/data/<name>.snapshot.json`, as highlighted code |
| The table | Read-only, Refresh (tooltip: when posts were last fetched; stale state after a failure), and the menu every web kind shares (`docs/contracts.md`, "what every web kind shares"): Open feed in browser, Replace link…, Remove source…. A post opens to be read with every field locked |

Every refusal is a toast (no link in it); every explanation is a tooltip.

## Files

| Layer | Files |
| --- | --- |
| Reader (shared, pure; also the loader's body) | `shared/properties/dataSources/feed/feedLimits.ts`, `feedXml.ts`, `feedText.ts`, `feedRead.ts` |
| Autodiscovery | `shared/properties/dataSources/feed/feedDiscovery.ts` |
| Loader text | `scripts/build/feedLoaderSource.mts` (assembly + the Astro part), `scripts/build/feedLoader.mts` (writes/checks), `shared/properties/generated/feedLoaderSource.ts`, `shared/properties/dataSources/feed/feedLoaderFile.ts` (path, version, 80 KB bound) |
| Contract | `shared/properties/cmsSources/feedSourceContract.ts`; the descriptor in `cmsSources/sourceConfig.ts` |
| Host | `electron/content/sources/feed/` (`feedFetch`, `feedSnapshot`, `feedConfigPatch`, `feedSourcePlan`, `feedSourceService`, `feedEntries`, `feedNetwork` (Desktop only)) |
| Panel | `src/features/cms/sources/feed/`, `src/ipc/feedSource.ts`; Refresh in `sourceRefresh.ts` |
| Words | `shared/properties/i18n/messages/*/cmsFeed.ts` (18 languages) |

After changing any of the four reader files, run `node scripts/build/feedLoader.mts`; the parity suite fails
while the generated module is stale.

## The reader

One table shape for every format: `id` (page address), `guid`, `title`, `link`, `published`, `updated`, `author`,
`summary`, `content`, `categories`, `image`, `enclosure`, `enclosureType`.

| Rule | How |
| --- | --- |
| Bounds | 5 MB, 1,000 items (refused past it, never cut), depth 32, 200,000 nodes, 32 attributes of 4,096 characters, names of 128, 1,000,000 characters of text per element; output fields clipped (100,000 characters for summary and content) |
| Entities | Only a fixed table of single characters (XML's five plus common HTML names) and numeric references; an unknown name stays as written. A DOCTYPE with an internal subset, and any `<!ENTITY`, is refused: billion laughs and XXE cannot happen, nothing is ever fetched. A public DOCTYPE (RSS 0.91) is skipped |
| Encoding | UTF-8 with or without a BOM, decoded strictly. UTF-16/32, or another declared encoding with non-ASCII bytes, is refused in words. NUL and other characters XML forbids are refused with their line and column |
| Namespaces | Resolved by URI (`dc:`, `content:`, `media:`, `itunes:`, `atom:`, RDF); the usual prefixes are also read when a feed forgets to declare them |
| HTML | Turned into plain text by a linear stripper: tags removed, `script`/`style`/`iframe`/… dropped with their content, paragraphs kept as one blank line, line breaks as one newline |
| Links | http(s) only, resolved against the feed's own address; `javascript:`, `data:`, `file:` and credentials are dropped |
| Dates | ISO 8601 (UTC) when they read as RFC 822 or ISO 8601; otherwise the feed's own words. Stored as text, so an odd date never stops a build |
| Page addresses | From the post's link (last path segment, plus meaningful query such as `watch?v=…`; tracking parameters dropped), guid or title, falling back in that order; repeats get `-2`, `-3`; unique per feed |
| Problems | `Result` with a code and, where it has one, a line and column (`FeedProblem`) |

## The generated loader

`feedLoader()` names itself `stacki-feed` (so `/__avb/refresh` with `{ loaders: ['stacki-feed'] }` reloads only
feeds) and carries its plain `source` descriptor. In `load()`:

1. https only; redirects followed by hand, at most 3, each on the feed's own host (Stacki saves the address the
   preview ended on, so a moved feed builds); 15 s; 5 MB streamed; media type must be XML, `+xml` or text.
2. A conditional GET (`If-None-Match`, `If-Modified-Since` from `meta`) when posts are cached; 304 keeps them.
3. Success: the store is replaced with the first `itemsMax` posts, each through the schema.
4. Failure with cached posts: a warning, the posts stay. Without: the committed snapshot, if any. Without that:
   the build fails with "Could not update the feed at <host>: <reason>" (the host only, never the path or query).

Astro clears its content cache when `content.config.ts` changes (docs/cms-sources-astro-facts.md §3), so the
first build after adding a source must reach the feed or use the snapshot: that is why the snapshot is on by
default.

## Refresh, cache and Studio

The limit, the "Not updated" state and the saved-copy fallback are shared by every web source: `docs/cms-sources.md`.

- Refresh (Desktop): safeFetch, the rows file rewritten (snapshot when kept, else the preview cache), the dev
  server asked to reload the `stacki-feed` loader. At most once per 30 s per source; a failure keeps the rows, marks
  them stale (a note beside the rows file) and toasts the reason.
- Studio: the same handlers with no network. It lists the posts its snapshot holds; the feed step, Refresh and
  Replace link are off, and a direct request is refused with "Works in Stacki Desktop" (`cmsSources.web.desktopOnly`,
  the sentence every web source uses).

## Decisions taken here

- Dates are strings in the schema (ISO when readable), so a feed with a date in its own words still builds.
- The schema is written into `content.config.ts`, not imported, so the person reviews and owns it.
- Review changes shows a snapshot's first 120 lines; the whole file is what is written (the revision covers it).
- The preview loads no image from the feed's site (no third-party request from the renderer).
- safeFetch's feed rule now accepts `text/plain` (static hosts serve `.rss` that way); the sniff still needs markup.
- The feed's loader file is `src/loaders/stacki-feed.ts` (the registry said `feed.ts`).

## Tests

| Suite | Covers |
| --- | --- |
| `test/shared/properties/dataSources/feed/feedRead.test.ts` | Corpus (RSS 2.0, WordPress, Medium, podcast, RDF, RSS 0.91, Atom html/xhtml, YouTube; entity bombs, XXE, deep nesting, huge attributes, invalid UTF-8, NUL, UTF-16, Latin-1, malformed), text rules, bounds, linear-time HTML, seeded fuzz |
| `…/feed/feedLoaderParity.test.ts` | Generated module fresh; strict type-check; parity on the corpus and random input; `load()` through fresh, 304, redirects, web page, oversize, down with cache, snapshot, nothing |
| `…/feed/feedDiscovery.test.ts`, `test/shared/properties/cmsSources/feedSourceContract.test.ts` | Autodiscovery; every contract parser and the descriptor |
| `test/electron/content/sources/feed/feedSourceService.test.ts` | Local HTTPS server through safeFetch's seams: preview, discovery, redirect, oversize, slow, wrong type, private addresses, add/list/refresh/replace/remove with undo, Studio without network |
| `…/feed/feedConfigPatch.test.ts` | Golden config texts and refusals |
| `…/feed/feedSourceBuild.test.ts` | Real `astro build` on 7 (and 5/6 via `STACKI_ASTRO_NODE_MODULES`): posts match the table, 304, warm cache, snapshot, failure |
| `test/renderer/cms/feedSourceStep.test.js` | The step in jsdom against the real service |
| `test/integration/feedSourceFlow.js` (outside the gate) | The built app end to end with screenshots; safeFetch is swapped for a fixture stand-in in the main process |

## Not built (v1)

HTML in posts (needs an approved sanitiser), other encodings, feeds behind sign-in, `http` or local feeds,
pagination (`rel="next"`), automatic background refresh, and a Studio-hosted fetch.
