# CMS sources: Astro facts (stage S0)

This page records what was true when the design was made; the sources that followed are described in `docs/cms-sources.md`.
Verified facts the CMS data-sources plan (CSV/TSV file, Sheet link, REST, RSS) builds on.
Every row below was checked by a real run unless the "How" column says "source read".
Why this page exists: Astro's loader and env APIs differ across majors, and several of the
plan's assumptions turned out wrong only when a real build ran.

## Plan changes (read these first)

| # | Change | Why (verified) |
|---|---|---|
| 1 | **CSV collections use a `tableFile()` wrapper around `file()`, not bare `file()`** | `file()` catches a parser error, logs `Error reading data from …` and carries on: the build **passes with an empty collection** (5, 6, 7). The wrapper rethrows after `file()` returns: build exits 1. Spreading `file()`'s loader keeps Stacki's introspection tag (Stacki still sees `kind: 'file'`). |
| 2 | **The CSV parser omits empty cells** (key absent, not `""`) | `z.string().url().optional()` rejects `""` (`InvalidContentEntryDataError`, build exits 1). With empty cells omitted, `.optional()` works for every field type and `csvNumber` needs no empty case. |
| 3 | **Row order is not page order on Astro 6 and 7** | `getCollection` returns entries **sorted by id** on 6/7 (dev and build); file order only on 5. Drop "reorder rows" for CSV, or make it write an explicit order column; loops sort by a field. |
| 4 | **"Keep last good" (decision 5) only helps a warm cache** | The cache is `node_modules/.astro/data-store.json` (build) or `.astro/data-store.json` (dev): never committed. Any edit to `src/content.config.ts` (Stacki adding a source), the Astro config or the Astro version **clears every collection and every `meta`**. A clean CI build, and the first build after adding any source, must reach every remote source. |
| 5 | **Secrets: `import.meta.env[name]` inside `load()`, nothing else** | Works in dev and build on 5/6/7, from `.env` and from the shell. `process.env` misses `.env` values. `astro:env/server` is unreliable from a loader and breaks Stacki's config reader. Top-level `import.meta.env` also breaks Stacki's config reader. |
| 6 | **Generated code imports `z` from `astro/zod`** | Works on 5/6/7. `z` from `astro:content` is deprecated on 6 and 7 (removed in 8). Astro 5 ships zod 3, Astro 6/7 zod 4: use only API both have (`z.string().url()` is fine on both). |
| 7 | **Dev refresh = Stacki's existing `/__avb/refresh`, scoped by loader name** | Astro has no refresh endpoint. `refreshContent({ loaders: ['stacki-rest'] })` refreshes only that loader's collections (verified: 1 API request; `['file-loader']` made 0). A separate `astro sync` does **not** refresh a running dev server. |
| 8 | **Minimum stays Astro 5.0.0** | 5.0.0 already has `file(…, { parser })` and `refreshContent`; 4.16 has neither (JSON-only `file()`, content layer behind `experimental.contentLayer`). |
| 9 | Facts doc name | The plan said `docs/data-sources.md`; this page is the S0 output. |

## Method

- **Astro versions:** 5.18.2, 6.4.8, 7.4.13 (real builds and dev servers); 5.0.0 and 4.16.19 by source read only.
- **Where Astro came from (no installs into the repo):** 7.4.13 = a copy of the repository's `studio/node_modules`;
  5.18.2 = a copy of a local project's `node_modules` (copied, never run in place); 6.4.8 = `npm install astro@6 --offline --ignore-scripts`
  (all from the local npm cache). The 5.0.0 and 4.16.19 tarballs were fetched with `npm pack` (two registry downloads,
  no scripts, nothing installed) only to read their `file()` loader source.
- **Fixture project** (one per major, in the session scratch folder, not committed): `src/content.config.ts` with
  `team` (`file()` + CSV parser, array shape), `teamKeyed` (parser returns an object keyed by id), `teamCapped`
  (parser throws past a row cap), `teamStrict` (the wrapper below), and `products` (custom REST loader);
  `src/pages/index.astro` printing `getCollection` for each; a client `<script>` reading `import.meta.env`;
  `.env` with `SECRET_KEY` and `PUBLIC_GREETING`; an integration exposing `refreshContent` on a dev route.
- **Remote API:** a local Node HTTP server on 127.0.0.1 with ETags, a request log and a switch to change the data.
  No third-party service was contacted.
- **Commands:** `astro sync`, `astro build` (exit code + `dist/index.html` + `grep -r` for the secret), `astro dev --ignore-lock`
  then `curl` of the page around each change.
- **Stacki side:** Stacki's own `readContentConfig` and `listEntries` (worktree `dist/`) run against the Astro 7 fixture.

## 1. `file()` loader with a custom `parser` (CSV)

| Question | Verified answer | How | Versions |
|---|---|---|---|
| Option shape | `file(path, { parser: (text: string) => Record<string, Record<string, unknown>> \| Array<Record<string, unknown>> \| Promise<…> })`. Only option. | Type file + build | 5.0.0 (source), 5, 6, 7 |
| Path base | Relative to the **project root** (`config.root`), e.g. `'src/data/team.csv'` (its doc comment says "content directory"; the code uses the root) | Build | 5, 6, 7 |
| Array result → id | `id = (row.id ?? row.slug).toString()`; a row with neither is **skipped** with a logged error, build continues | Source + build | 5, 6, 7 |
| Object result → id | Each key is the id; value is the data (`$schema` key ignored) | Build (`teamKeyed`) | 5, 6, 7 |
| `data` | The row after the schema: unknown keys (including the `id` the parser added) are **stripped** when a `z.object` schema exists | Build | 5, 6, 7 |
| Entry keys | `{ id, data, filePath: 'src/data/team.csv', collection }` | Build | 5, 6, 7 |
| Parser throws | `[ERROR] [file-loader] Error reading data from …`; collection empty (or stale in dev); **build exit 0** | `teamCapped` build | 5, 6, 7 |
| Schema mismatch | `InvalidContentEntryDataError`, **build exit 1** | Build | 5, 6, 7 |
| Duplicate ids | 5/6: warning, later row wins. 7: warning, or **throws** when `prerenderConflictBehavior: 'error'` | Source read | 5, 6, 7 |
| Multi-line quoted cell, CRLF | Kept as written inside the cell (`"Line one\r\nline two"`) when the parser is RFC 4180 | Build | 5, 6, 7 |
| Dev file watching | `file()` watches its file: a CSV edit shows on the next request, no restart | Dev + `curl` | 5, 6, 7 |

Fail-fast wrapper (verified: row cap → build exit 1; normal file → exit 0; Stacki still reads it as `kind: 'file'`):

```ts
import { file } from 'astro/loaders';

export function tableFile(fileName: string, options: TableOptions) {
  const parse = tableParser(options);
  let failure: unknown;
  const inner = file(fileName, {
    parser: (text: string) => {
      failure = undefined;
      try {
        return parse(text);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  });
  // The spread keeps file()'s own properties, symbol keys included (Stacki's introspection tag).
  return { ...inner, load: async (context: Parameters<typeof inner.load>[0]) => { await inner.load(context); if (failure !== undefined) { throw failure; } } };
}
```

## 2. Secrets (`.env`) at content-sync time

| Question | Verified answer | How | Versions |
|---|---|---|---|
| `import.meta.env.NAME` inside a loader's `load()` | **Works** in sync, build and dev; holds `.env` values and shell variables; dynamic `import.meta.env[name]` works | Probe log | 5, 6, 7 |
| `import.meta.env` at the top level of `content.config.ts` | Works in Astro, but **Stacki's config reader fails** (`import.meta.env` is undefined in its Node child) | Astro build + Stacki `readContentConfig` | 5, 6, 7 / Stacki |
| `process.env.NAME` | **Not** filled from `.env` (`undefined`); only shell variables | Probe log | 5, 6, 7 |
| `astro:env/server` `getSecret` (dynamic import in `load()`) | Unreliable: Astro 5 `Vite module runner has been closed`; 6/7 sometimes `transport was disconnected`. A static import **breaks Stacki's config reader** (`ERR_UNSUPPORTED_ESM_URL_SCHEME`) | Probe log + Stacki | 5, 6, 7 |
| Does a non-`PUBLIC_` value reach the browser? | **No**: `grep -r` of `dist/` finds the secret 0 times even with a client script reading `import.meta.env.SECRET_KEY`; `PUBLIC_*` is inlined (found once) | Build + grep | 5, 6, 7 |
| Server-side page code | Sees non-`PUBLIC_` values at build (renders into static HTML if printed: never print a secret) | Build | 5, 6, 7 |

**Safe pattern:** the config passes only the variable **name** (`env: 'SHOP_API_TOKEN'`); the loader reads
`import.meta.env[name]` inside `load()`, and refuses names starting `PUBLIC_`.

## 3. Refresh in dev, and what survives between builds

| Question | Verified answer | How | Versions |
|---|---|---|---|
| Where the store lives | Dev: `.astro/data-store.json`. Build and CLI `astro sync`: `node_modules/.astro/data-store.json` (`cacheDir`). 7 can split it into a folder with `experimental.collectionStorage: 'chunked'` (source read) | `ls` after each command | 5, 6, 7 |
| `meta` survives | Yes, in the same file: second build sent `If-None-Match: "v1"`, got 304, entries kept | Server request log | 5, 6, 7 |
| Remote down, cache warm | Loader that returns early keeps the cached entries; build passes | Build on a closed port | 5, 6, 7 |
| Remote down, no cache | Loader throw → **build exit 1** | Build | 5, 6, 7 |
| What clears the store | `content.config.ts` text change ("Content config changed / Clearing content store"), Astro config change, Astro version change. Store **and** `meta` cleared. A loader file edit (`src/loaders/*.ts`) does **not** clear it | Build after each edit | 5, 6, 7 |
| Custom loader in dev | Runs once at dev start; an API change does **not** show until refreshed | Dev + `curl` | 5, 6, 7 |
| `refreshContent` | Given to integrations in `astro:server:setup`; `refreshContent({ loaders: ['stacki-rest'] })` re-runs only loaders with that `name` and the page shows new data on the next request. No args = every loader | Dev + request log | 5.0.0 (source), 5, 6, 7 |
| Separate `astro sync` while dev runs | **No effect** on the dev server (it writes the build store, dev reads `.astro/`) | Dev + `curl` | 5, 6, 7 |
| Stacki today | `electron/preview/markerConfig.ts` adds `POST /__avb/refresh`. It first refreshed every loader; it now takes an optional `{ "loaders": ["stacki-rest"] }` (at most 16 names of 64 characters, body up to 4 KB) and passes it to `refreshContent`, so one source's Refresh does not refetch the others. No body: every loader, as before | Source read | — |

## 4. What `getCollection` returns, and what Stacki's scan sees

| Loader kind | `getCollection` entry | Order | How |
|---|---|---|---|
| `file()` + parser, array | `{ id, data, filePath, collection }` | 5: file order. 6/7: sorted by id | Build, rows `zed, anna, ben` |
| `file()` + parser, keyed object | `{ id, data, filePath, collection }` | same | Build |
| Custom loader (`store.set({ id, data, digest })`) | `{ id, data, digest, collection }`; no `filePath` unless set | 5: insertion order. 6/7: sorted by id | Build + dev |

What Stacki's scan reports for the same fixture (Stacki's `readContentConfig` + `listEntries`, Astro 7 fixture):

| Collection | Stacki sees | Astro builds |
|---|---|---|
| `team` (`file()` + parser) | `kind: 'file', parser: true`, editable, ids `0 1 2 3` (4 rows) | ids `anna ben zed` (3 rows) |
| `teamCapped` (parser throws) | 4 editable rows | 0 entries |
| `teamStrict` (wrapper) | `kind: 'file', parser: true` (tag survives the spread) | 3 rows / exit 1 past the cap |
| `products` (custom) | `kind: 'custom', name: 'stacki-rest'`, read-only, 0 entries, reason "built by a loader in this project" | 2 or 3 rows |

**Exact gaps** (found at S0; the Status column was checked against the code after the sources merged):

| # | Gap | Where | Status |
|---|---|---|---|
| G1 | The `file()` stub keeps only `parser: true`; a `source` descriptor on the parser function is lost, so Stacki cannot tell its own CSV parser from anyone else's | `electron/content/workers/stubAstroLoaders.mjs` `file()` | Closed: Stacki's own parser is recognised by its marker line and `source` descriptor (`cmsSources/loaderRecognition.ts`) |
| G2 | A custom loader is described as `{ kind: 'custom', name }`; any `source` descriptor on the loader object is dropped | `electron/content/workers/introspect.mjs` `describeLoader` | Closed: the descriptor of a custom loader is read (`loaderRecognition.ts`), so `stacki-sheet`, `stacki-rest` and `stacki-feed` are known sources |
| G3 | `.csv` entries are read by Stacki's line-based CSV: a multi-line cell becomes two records (4 vs 3) | `electron/content/formats/csv.ts`, `contentEntries.ts` `fileEntries` | Closed for a CSV source Stacki added: its rows are read with the codec its loader uses (`sources/csvTable.ts`). Another project's own `.csv` collection still goes through the line-based reader |
| G4 | Array ids: Stacki uses `id` (strings only) else the **row index**; Astro uses `(id ?? slug).toString()`. Mismatch for slug-only and numeric ids, CSV and JSON alike | `contentEntries.ts` `locateRecords` | Not changed here: for a collection Stacki did not add, ids still follow the old rule. A source Stacki added lists the ids its loader makes |
| G5 | A parser that throws: Stacki lists editable rows while the build has none | `contentEntries.ts` (never runs the parser) | Closed for a CSV source Stacki added (a file the codec refuses is read-only with the reason). Not changed for another project's parser |
| G6 | Custom-loader collections: `listEntries` returns none with the "built by a loader" reason; `astroRemoteService.ts` `inFiles()` drops `custom`, so they never reach the CMS table; `content:collections` counts 0; the loop picker lists the name and schema fields, entries only via the dev server's `/__avb/data` | `contentEntries.ts`, `astroRemoteService.ts`, `electron/handlers/contentHandlers.ts` | Closed for Stacki's own sources: the table lists the cache or saved copy (`sheetListing.ts`, `restRowsOf`, `feedRowsOf`). Another project's custom loader still lists nothing |
| G7 | The config reader cannot evaluate top-level `import.meta.env` or a static `astro:env/*` import (`astro:*` is external) | `electron/content/contentConfig.ts` bundling | Avoided by design: generated loaders read `import.meta.env[name]` inside `load()` only, and the config reader never runs `load()` |
| G8 | `/__avb/refresh` refreshes every loader; it should accept loader names so one source refresh does not refetch all remotes | `electron/preview/markerConfig.ts` | Closed: `/__avb/refresh` accepts loader names (see the "Stacki today" row in section 3) |
| G9 | Config file search order differs: Stacki tries `.ts` first, Astro `.mjs` first (only matters with two config files). Stacki also reads `src/content/config.*`, which 6/7 refuse | `contentConfig.ts` `CONFIG_FILES` | Not changed here |

## 5. Astro version differences

| Topic | 5 | 6 | 7 | How |
|---|---|---|---|---|
| Config file | `src/content.config.*` first, then legacy `src/content/config.*` (only legacy with `legacy.collections: true`) | `src/content.config.*` only; `src/content/config.*` throws `LegacyContentConfigError` unless `legacy.collectionsBackwardsCompat: true` | same as 6 | Source read |
| Collections without a loader | Legacy `type: 'content'` collections still work | Every collection needs a loader (`ContentCollectionMissingLoader`) | same as 6 | Source read |
| `z` import | `astro/zod` and `astro:content` | `astro/zod`; `astro:content` deprecated | `astro/zod`; `astro:content` deprecated (removed in 8) | Build + type comments |
| zod | 3.25 | 4.3 | 4.6 | `package.json` |
| `getCollection` order | Insertion order | Sorted by id | Sorted by id | Build + dev |
| Duplicate id in `file()` | Warn, last wins | Warn, last wins | Warn, or throw with `prerenderConflictBehavior: 'error'` | Source read |
| CLI binary | `astro.js` | `bin/astro.mjs` | `bin/astro.mjs` | `package.json` `bin` |
| Node | ≥ 18.20.8 | ≥ 22.12.0 | ≥ 22.23.4 | `package.json` `engines` |
| `astro dev` run by an agent | foreground | foreground | **detaches** unless `--ignore-lock` (Stacki already passes it) | Dev run |

**Older Astro (< 5):** refuse. Add-source rows are disabled with the tooltip **"Needs Astro 5 or later."**
No fallback path. Why: 4.16 `file()` takes no options (JSON only), the content layer is behind
`experimental.contentLayer`, and `refreshContent` does not exist (4.16.19 tarball, source read).
The version comes from the project's installed `astro/package.json` (`electron/content/sources/astroInstalled.ts`).

## Fixtures

`test/fixtures/cmsSources/` holds the byte-exact CSV samples the later stages test against:

| File | Covers |
|---|---|
| `team.csv` | LF, ids out of order (`zed, anna, ben`), quoted comma, multi-line cell, doubled quotes, empty cells, URL, boolean and number columns |
| `team-crlf-bom.csv` | UTF-8 BOM, CRLF, quoted comma |
| `team.tsv` | Tab delimiter, comma inside an unquoted cell |
