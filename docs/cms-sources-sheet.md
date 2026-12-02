# CMS source: Google Sheet or CSV link

A shared Google Sheet, a sheet published to the web, or any public `https://` CSV file becomes a **read-only** content
collection. Clients edit the rows in Google Sheets; Stacki shows them, binds them, and fetches them again on Refresh.
The built site fetches the sheet itself at build time, through a loader file Stacki writes into the project, and needs
no Stacki. Owner decisions this follows (numbers as the plan gave them; the plan is not in the repository): read-only
with "Open in Google Sheets" (3), keep last good data (5), `http:` and local addresses blocked (6), Refresh in Desktop
only (7). Index, shared Refresh rules and the other sources: `docs/cms-sources.md`.

## What the person sees

| Where | What |
|---|---|
| Add source → **Google Sheet or CSV link** | One link field (paste loads at once; Load / Enter for a typed link). The (i) tooltip says the sheet must be shared "Anyone with the link can view" or published, and that only public data works (no sign-in, no keys). |
| After loading | The link's kind as a quiet chip (Google Sheet + tab, Published Google Sheet, CSV file on host; the tab's tooltip says how to use another tab), then the CSV step's own controls: delimiter, header row, page address column, collection name, column types over the first 20 rows. |
| Save a copy in the project | On by default. Tooltip: the rows are kept in `src/data/<name>.snapshot.csv` so a build works when the sheet can't be reached; Stacki updates it on each refresh. |
| Review changes | Every file as highlighted code: the content config, `src/loaders/table-file.ts`, `src/loaders/sheet-link.ts`, the saved copy (its first 21 lines). Add writes exactly that, as one undo step. |
| Table header | Read-only marker, **Refresh** (tooltip: "Last fetched 5 minutes ago"), a quiet **Not updated** tag after a failed attempt (tooltip: "Couldn't update. Showing data from 2 h ago."), and a **…** menu: Open in Google Sheets (Open link for a CSV link), Replace link…, Remove source…, the same for every web kind. |
| Studio | The same table from the saved copy; Refresh, Replace link and Remove are off with the tooltip "Works in Stacki Desktop" (`cmsSources.web.desktopOnly`). Adding a sheet says the same as a toast. |

Every refusal is a toast with one plain sentence (`cmsSheet.*`, `safeFetch.*`, 18 languages). Nothing is appended
under a control.

## Links

`shared/properties/cmsSources/sheet/sheetLink.ts` parses a pasted link once (Result) into the address both Stacki and
the loader fetch:

| Pasted | Fetched (`exportUrl`) | Opened (`openUrl`) |
|---|---|---|
| `…/spreadsheets/d/<id>` with `/edit`, `/edit#gid=N`, `/edit?usp=sharing`, `/view`, `/htmlview`, `/export?format=…`, `/u/1/d/<id>/…` | `https://docs.google.com/spreadsheets/d/<id>/export?format=csv[&gid=N]` | `…/d/<id>/edit[#gid=N]` |
| `…/spreadsheets/d/e/<pubid>/pubhtml`, `/pub?output=csv\|tsv`, `?gid=N&single=true` | `…/d/e/<pubid>/pub?[gid=N&single=true&]output=csv` | `…/d/e/<pubid>/pubhtml[?gid=N&single=true]` |
| Any other public `https://` link | itself, without its fragment | itself |

Refused (with the reason the toast gives): empty, over 2048 characters, not a link, any scheme but `https`, a user name
or password (`https://docs.google.com@evil…`), local and private addresses and low ports (safeFetch's own target rules),
a Sheets path on a host that only looks like Google (`docs.google.com.evil.net`, `docs-google.com`, `sheets.google.com`),
Google Docs/Forms links, and Sheets shapes Stacki does not know (`gviz`, an odd tab id, two tabs that disagree). Only
the spreadsheet id and the tab survive a Google link; tracking parameters are dropped. The tab comes from the link: to
use another tab, the person copies that tab's link (tab names are not scraped from Google's pages).

## Fetching in Stacki

The Refresh limit, the stale state and the saved-copy fallback below are the rules every web source shares
(`docs/cms-sources.md`); this section is the sheet's detail.

`electron/content/sources/sheet/sheetFetch.ts`, Desktop main only, every hop through **safeFetch** (`docs/safe-fetch.md`:
public https only, every resolved address checked and pinned, no cookies or credentials, 8 MB decoded, 15 s for
everything). Redirects are followed here by hand (at most 3) under the loader's host rule: a Google link may land on
`docs.google.com` and `*.googleusercontent.com` (Google's CSV download hosts), any other link stays on its own host.

| Google answers | Toast |
|---|---|
| A redirect to its sign-in (`accounts.google.com`, never followed), 401, 403, or an HTML page | This sheet isn't shared. Set it to 'Anyone with the link can view'. |
| 404 | Google Sheets can't find this sheet. Check the link. |
| Another site's HTML page | That link opens a web page, not a CSV file. |
| A redirect to a host the link does not allow | That link sends Stacki to another site, so Stacki doesn't follow it. |
| Private address after DNS, too large, too slow, wrong type, HTTP error | safeFetch's sentence |
| Bytes that are not UTF-8, or a CSV the codec refuses | The CSV codec's sentence, with line and column |

What a preview fetched is kept in main memory for 10 minutes (at most 8 sheets), keyed by the fetched address, so the
review and the add write exactly the rows the person saw without fetching again. The panel never sends rows.

**Refresh** (`sheetEdit` `refresh`): at most **one fetch per source per 30 s**, the limit every web kind shares
(`electron/content/sources/webRefresh.ts`); a second click gets "This source was just refreshed. Try again in N
seconds." A good fetch is read
as the build will read it (same codec, ids, address checks), then kept: `.stacki/preview/sources/<name>.csv` (this
computer's cache, Git-ignored), `.stacki/preview/sources/<name>.json` (fetched-at and failed-at times), and the saved
copy when the source keeps one (rewritten only when its text changed; never part of an undo step, never deleted). Then
the running dev server is asked to refresh only this loader (`POST /__avb/refresh {"loaders":["stacki-sheet"]}`), so
the preview fetches the sheet itself. A failed fetch writes only the failed-at time: the rows shown stay, marked stale.

The table lists the cache when there is one, else the saved copy (`sheetListing.ts`), read-only, with the ids, field
keys and left-out empty cells the build makes.

## The generated code

| File | Written |
|---|---|
| `src/loaders/table-file.ts` | Once (the CSV source's codec and column helpers, `csvLoaderSource.ts`); kept when edited; refused when somebody else's file is there |
| `src/loaders/sheet-link.ts` | Once (`sheetLoaderSource.ts`, marker `// stacki:source sheet-link v1`); same rules |
| `src/content.config.ts` | The collection, through the shared config engine (`csvConfigPatch.ts` `addLoaderCollection`) |
| `src/data/<name>.snapshot.csv` | When "Save a copy" is on: the fetched CSV, byte for byte |

```ts
import { sheetLoader } from './loaders/sheet-link';
import { csvBoolean } from './loaders/table-file';

const locations = defineCollection({
  loader: sheetLoader({ url: 'https://docs.google.com/spreadsheets/d/<id>/export?format=csv&gid=0', idColumn: 'slug', snapshot: 'src/data/locations.snapshot.csv' }),
  schema: z.object({ slug: z.string(), city: z.string().optional(), open: csvBoolean.optional() }),
});
```

Every column but the address is `.optional()`: a sheet changes after it is added, and an empty cell later must not
fail a build. `z` comes from `astro/zod` (facts §6). The loader's `source` descriptor (`{ stacki: 1, kind:
'sheet-link', url, idColumn, delimiter, header, snapshot? }`) plus the marker make the collection a `sheet-link` source
(`loaderRecognition.ts`); `sourceConfig.ts` accepts only a link `parseSheetLink` accepts and a project-relative
`.csv` snapshot path.

### The loader at build time

The site cannot import Stacki's safeFetch, so `sheet-link.ts` carries its own small guard: `https:` only, no user name
or password, manual redirects (at most 3) only to the hosts the link allows (as above), one 15 s deadline for every
hop and the body, an 8 MB cap counted while streaming (and from `Content-Length`), CSV media types only, UTF-8 only. A
Google sign-in page or 401/403 says the sheet isn't shared. Messages name the host only, never the path or query.
Private-address blocking is not repeated: the site's owner chose the link (`docs/safe-fetch.md`).

**Keep last good** (decision 5):

| Fetch | Astro's store has rows | Saved copy exists | Result |
|---|---|---|---|
| OK, rows read | — | — | Rows replaced; ETag kept in `meta` for a conditional request next time (304 keeps the rows) |
| Failed, or the CSV no longer reads (e.g. a repeated address) | yes | — | Rows kept; `[WARN] Couldn't update the sheet from <host>: <reason> Keeping the rows from the last sync.` |
| Failed | no (clean CI build, or the first build after the content config changed: facts §3) | yes | Saved copy read; warning names it |
| Failed | no | no | Build fails: `Couldn't fetch the sheet from <host>: <reason>` |
| Rows fail the schema (a column renamed in the sheet) | — | — | Build fails loudly (rows checked before the kept ones go) |

## Contract

`docs/contracts.md`, "CMS sources: a Google Sheet or CSV link". Shapes and parsers:
`shared/properties/cmsSources/sheet/sheetSourceContract.ts`.

## Permissions

Adding, replacing the link and removing need `settings:cms` and `panel:cms` (the CSV source's rule,
`sourcePermissions.ts`); Refresh needs `panel:cms`. Public sheets only: no key is read, stored or sent.

## Tests

| Suite | Covers |
|---|---|
| `test/shared/properties/cmsSources/sheet/sheetLink.test.ts` | The link matrix: every Sheets shape, published links, CSV links, userinfo tricks, lookalikes, local/private, schemes, odd tabs, over-long; the descriptor parser |
| `test/shared/properties/cmsSources/sheet/sheetLoaderSource.test.ts` | The generated loader run with a scripted fetch: guard, redirects, not shared, size cap (declared and streamed), deadline, keep last good, 304, snapshot fallback, no cache and no copy, schema mismatch, descriptor; strict TypeScript against the real Astro types |
| `test/electron/content/sources/sheetSourceService.test.ts` | The service over a local HTTPS stand-in for Google (safeFetch seams): preview, plan, add, listing, refresh, rate limit, stale, undo, replace, remove, every refusal, Studio |
| `test/electron/content/sources/sheetSourceBuild.test.ts` | Real `astro build` on 7 (and 5, 6 through `STACKI_ASTRO_NODE_MODULES`) with the test CA (`NODE_EXTRA_CA_CERTS`) and a preload that sends Google's names to the stand-in and refuses every other connection |
| `test/renderer/cms/sheetSourceStep.test.js` | The step, the table header and Studio in jsdom against the real service |
| `test/renderer/cms/sheetSourceChromium.test.ts` | Real Chromium look (fills, gutters, no paragraphs) and screenshots (`STACKI_SHEET_SOURCE_SHOTS`) |

The test certificates (`test/fixtures/cmsSources/sheetCertificates.json`) are from a throwaway CA whose key was not kept.

## Not in v1

Write-back to Sheets (needs Google OAuth), private sheets (would need the Sheets API and a key), a tab picker (tabs
come from the link), scheduled refresh (none: bounded work, no surprise traffic), and fetching in Studio.
