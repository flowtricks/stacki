# CMS sources

Where a CMS collection's rows can come from besides Stacki's own content files. Each source is an ordinary Astro
collection: Stacki writes a loader file and a config entry into the site, so the built site reads the data with no
Stacki. Why: the person owns the code, reviews it before it is written, and the site keeps building if Stacki is gone.

## The four sources

| Source | Rows come from | In Stacki Desktop | In Studio | Details |
|---|---|---|---|---|
| **Spreadsheet file (CSV)** | A `.csv` or `.tsv` in the project | **Editable**: cells, rows, columns | **Editable** (no network needed) | Below; wire shapes in `docs/contracts.md` |
| **Google Sheet or CSV link** | A shared or published Google Sheet, or any public https CSV | Read-only; Refresh | Read-only, from the saved copy | `docs/cms-sources-sheet.md` |
| **API (JSON link)** | A public https address that returns JSON, with an optional key | Read-only; Refresh | Read-only, from the saved copy | `docs/cms-sources-rest.md` |
| **Blog or news feed (RSS)** | An RSS or Atom feed, or a website that names one | Read-only; Refresh | Read-only, from the saved copy | `docs/cms-sources-feed.md` |

Why only CSV is editable: it is the only source whose data is a file in the project. The other three live on someone
else's server; writing back needs that service's sign-in (for Sheets, Google OAuth) and is not built. Each says
where to change the data: Google Sheets, the API's own tool, the blog.

## Names, kept the same everywhere

| `kind` in the descriptor | Loader file | Function | Astro loader name | Marker line | Saved copy |
|---|---|---|---|---|---|
| `csv-file` | `src/loaders/table-file.ts` | `tableFile()` (wraps Astro's `file()`) | `file-loader` (Astro's) | `// stacki:source csv-file v1` | the file itself |
| `sheet-link` | `src/loaders/sheet-link.ts` | `sheetLoader()` | `stacki-sheet` | `// stacki:source sheet-link v1` | `src/data/<name>.snapshot.csv` |
| `rest-api` | `src/loaders/rest-json.ts` | `restLoader()` | `stacki-rest` | `// stacki:source rest-api v1` | `src/data/<name>.snapshot.json` |
| `rss-feed` | `src/loaders/stacki-feed.ts` | `feedLoader()` | `stacki-feed` | `// stacki:source rss-feed v1` | `src/data/<name>.snapshot.json` |

- `table-file.ts` also holds the CSV codec and column helpers; `sheet-link.ts` imports it.
- A loader file is written once, kept when the person edited it, and refused when the path holds someone else's file.
  Why: Stacki never overwrites code it did not write.
- The marker and the loader's plain `source` descriptor together make a collection a Stacki source
  (`shared/properties/cmsSources/loaderRecognition.ts`). A look-alike without both stays an ordinary loader, read-only.
- Strings: namespaces `cmsSources` (shared), `cmsSheet`, `cmsRest`, `cmsFeed` and `safeFetch`, in 18 languages.
  Translation choices a native speaker should confirm: `docs/cms-sources-translation-notes.md`.

## Refresh, stale and the saved copy (the same for all three web sources)

| Topic | Rule | Why |
|---|---|---|
| Where | **Desktop only.** Studio has no network for sources and shows its saved copy; Refresh, Replace link / Edit connection and Remove are off with the tooltip "Works in Stacki Desktop". | A hosted server must not fetch links people paste. |
| Limit | **One fetch per source per 30 seconds** (`WEB_REFRESH_LIMITS.refreshIntervalMsMin`). A second press gets "This source was just refreshed. Try again in N seconds." An add or an edit that fetches counts as the latest turn. | The source is never hammered; the same sentence for every kind. |
| What a fetch does | Reads the reply as the build will, writes Stacki's cache in `.stacki/preview/sources/` (Git-ignored), rewrites the saved copy when its text changed, and asks the running dev server to reload only that loader: `POST /__avb/refresh` with `{ "loaders": ["stacki-sheet"] }` (or `stacki-rest`, `stacki-feed`). Never an undo step. | Refreshing one source must not refetch every remote source. |
| **Stale** | A failed fetch changes no rows. It records the failure time (sheet: its state file; REST: the cache's `failedAtMs`; feed: `<name>.refresh-failed.json`), the header shows a quiet "Not updated" tag, the tooltip says "Couldn't update. Showing data from 2 h ago.", and a toast gives the reason. A fetch that works clears it. | A broken link must not blank the table or the person's work. |
| What the table shows | Stacki's cache, else the saved copy; read-only. | Opens instantly; no fetch to look. |
| **Saved copy** (build-time fallback) | The build tries the source. If it fails: Astro's store from the last run (a warm cache) -> the saved copy -> **the build fails**, naming the host only. A reply the schema refuses always fails the build. | Astro clears its store whenever `content.config.ts` changes, and a clean CI build starts empty (`docs/cms-sources-astro-facts.md`, section 3), so a copy committed with the site is the only fallback that survives. |
| Saved copy default | On for a link, a sheet and a feed; **off for an API with a key** (data served with a key may be private and the copy is committed). Never deleted by Stacki. | Safe by default for secrets, resilient by default for public data. |
| Who | Refresh needs `panel:cms`; adding, replacing the link and removing need `settings:cms` and `panel:cms` (`sourcePermissions.ts`). | |

## Fetching, in Stacki and in the site

- **Stacki fetches through `safeFetch`** (`docs/safe-fetch.md`): public https only, every resolved address checked and
  pinned, no cookies, 3 redirects at most, 15 s, bounded size. Local and `http` sources are refused (v1).
- **The generated loader cannot use `safeFetch`**: it runs in the site's own Node. It pins the host name, refuses other
  hosts and http, and bounds time and size, but does not check the address a name resolves to. Why this is accepted:
  the site's owner chose the address and runs the build, and Stacki already refused private addresses when adding it.
- Messages name the host only, never the path or query; a key is never in a message, log line or project file other
  than `.env` (`docs/cms-sources-rest.md`).

## What each source can and cannot do

| | CSV file | Sheet / CSV link | API (JSON) | Feed (RSS) |
|---|---|---|---|---|
| Edit rows in Stacki | Yes | No (edit in Sheets) | No | No |
| Add, rename, move, remove columns | Yes | No | No | No |
| Keys or private data | n/a | **No** (public only) | Key kept in `.env`, never in code | No |
| Row limit | 5,000 rows, 64 columns, 8 MB | same codec, 8 MB | 5,000 items, 8 MB | 1,000 items read, 10-200 kept, 5 MB |
| Several pages of results | n/a | n/a | **No**: one request | **No** |
| Page addresses | A column; non-empty, unique, slug-safe | same | A field you choose | Link, ID or title |
| Needs | Astro 5 or later | Astro 5 or later | Astro 5 or later | Astro 5 or later |

The CSV source is described here because it has no page of its own: **Add source** -> **Spreadsheet file (CSV)** lets
the person pick a `.csv` or `.tsv` already in the project or make a new empty table. Stacki writes the config entry
and `table-file.ts`, never deletes the data file, and every change (cell, row, column, add, remove) is one undo step
that writes all its files or none. The loader throws on a bad file so the build fails instead of passing with an empty
collection (`docs/cms-sources-astro-facts.md`, change 1). Row order is not page order on Astro 6 and 7 (rows sort by id).

## Deferred (not built, and why)

| Not built | Why |
|---|---|
| **Pagination** (API "next" link or `?page=`, feed `rel="next"`) | Each needs its own bounds on both sides (pages, items, bytes, time) and a parity test. v1 makes one request; the item and size caps already bound it. The step says how many items arrived. |
| **Tab picker** for a Google Sheet | Tab names are not scraped from Google's pages. The person copies the other tab's link (the tab's tooltip says so). |
| **Private sheets** | Needs the Sheets API and a key; v1 reads no sign-in and no key for sheets. |
| **Upload a file** into a CSV source | Not built in v1. The file must already be in the project (or the person starts a new empty table), so Stacki never copies a file from outside the project into it. |
| **Image thumbnails** from a feed or API | The preview loads nothing from the source's site: no third-party request from the renderer. |
| Write-back to Sheets or an API, POST APIs | Needs sign-in and a body allowlist; `safeFetch` is GET-only. |
| Scheduled refresh, fetching in Studio | No surprise traffic; Studio has no network for sources. |
| HTML in feed posts, other feed encodings, `http` or local sources | Needs an approved sanitiser; UTF-8 only; v1 safety rule. |

## Where things are

| Layer | Files |
|---|---|
| Contracts and parsers | `shared/properties/cmsSources/` (`sourceConfig.ts`, `loaderRecognition.ts`, `*SourceContract.ts`, `sourcePermissions.ts`) |
| Codecs and loader text | `shared/properties/dataSources/csv/`, `.../feed/`; `cmsSources/sheet/`, `cmsSources/rest/` |
| Host (Desktop main, Studio server) | `electron/content/sources/` (`webRefresh.ts` is the shared Refresh rule) |
| Panel | `src/features/cms/sources/` (`web/` is the shared header and menu) |
| Words | `shared/properties/i18n/messages/*/cmsSources.ts`, `cmsSheet.ts`, `cmsRest.ts`, `cmsFeed.ts` |
| Facts the design stands on | `docs/cms-sources-astro-facts.md` |
