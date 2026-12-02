# CMS source: an API that returns JSON (REST)

Stage S4 of the CMS data-sources plan. A web address that returns JSON becomes a **read-only** content collection:
the site's build fetches it with a loader Stacki writes into the project, and Stacki's CMS table shows the same rows.
Index and the Refresh, stale and saved-copy rules every web source shares: `docs/cms-sources.md`.
Facts it builds on: `docs/cms-sources-astro-facts.md`. Wire shapes: `docs/contracts.md`, "CMS sources: an API that
returns JSON". Guarded fetch: `docs/safe-fetch.md`.

## What the person does

| Step | What they see |
|---|---|
| Add source… → **API (JSON link)** | Web address; Key: none, in the Authorization header, in a header they name, or in the address (a query parameter); the key's value as a password field |
| Get sample | The host it read from (ASCII, so a lookalike name shows), the lists found (`data.items · 24 items`), the first items with one column per field: a switch to keep it, its type (Dropdown, starting on the guess), its key in code (tooltip) |
| Choose | Page addresses from (fields that would leave gaps or repeat say so), collection name, **Save a copy in the project** |
| Review changes | Every file as highlighted code; the key only as `STACKI_API_PRODUCTS=••••••••` |
| Done | The table, read-only, with Refresh (tooltip: when it was fetched) and the menu every web kind shares: Open link, Edit connection…, Remove source… |

Errors are toasts; explanations are tooltips. Studio shows the rows from the saved copy; the menu row, Refresh,
Edit connection and Remove are Desktop-only there, and their tooltips say so (plan decision 7).

## Files Stacki writes

| File | When |
|---|---|
| `src/content.config.ts` | Always: the collection, `restLoader({ url, itemsPath, idField, headers?, params?, snapshot?, fields })`, and the schema |
| `src/loaders/rest-json.ts` | Once (marker `// stacki:source rest-api v1`); kept when edited; refused when that path holds someone else's file |
| `.env` | With a key: `STACKI_API_<COLLECTION>=<value>`, through the Settings → Secrets store (private new file, revision checks) |
| `.env.example` | With a key, when the project keeps that file: `STACKI_API_<COLLECTION>=` (no value) |
| `src/data/<collection>.snapshot.json` | When "Save a copy in the project" is on; updated by every Refresh |
| `.stacki/preview/sources/<collection>.json` | Always (ignored by Git): what the table opens from |

The key's value is in `.env` only. The config and descriptor name its variable; the loader reads it inside
`load()` as `import.meta.env[name]` (never at the top of a file, never a `PUBLIC_` name, which Vite inlines into
pages). Every copy Stacki writes (snapshot, cache) is checked first: a reply that contains the key's text is not
saved ("The reply contains the key itself…").

**Save a copy** starts **on** for an API with no key and **off** for one with a key: data an API serves with a key
may be private, and the copy is committed with the site. The switch's tooltip says so.

## Fields

- Fields are read from the first 200 items. A key whose values are plain (text, numbers, true/false) is one field;
  a list of plain values is a List; an object is read through its own fields **one level down**, each its own field
  (`maker.name` → `makerName`); anything deeper, or a list of objects, is kept as **JSON text** ("Data as text").
- Keys in code are identifiers: a plain key stays (`first_name`), others become camelCase (`first-name` →
  `firstName`), a nested key joins its parent. (The plan's "dotted keys" would read as nesting in `entry.data.a.b`
  bindings, so the label shows the dotted path and the key is an identifier.)
- Types and their zod (zod 3 and 4 alike): Text / Long text `z.coerce.string()`, Number `z.coerce.number()`,
  Switch `z.boolean()`, Date `z.coerce.date()`, Link / Image link `z.string().url()`, List
  `z.array(z.union([z.string(), z.number(), z.boolean()]))`, Data as text `z.string()`. Every field but the page
  address is `.optional()`: an API may leave any of them out, and a missing value is left out of the row, never `""`.
- Page addresses: the chosen field's value as a slug (the CSV source's rule). Items without one, or repeating an
  earlier one, are left out and counted in the build log. The suggestion is a field named `slug`, `id`, `handle`,
  `key`, `uuid`, `code` or `sku` that every sampled item has without repeats, else the first such text or number field.
- `__proto__`, `constructor` and `prototype` are never read from a reply or written as a key, on either side.

## Limits

| Limit | Value | Where |
|---|---|---|
| Reply size (decoded) | 8 MB | safeFetch; the loader streams and stops |
| Items kept | 5,000 (first ones; the rest counted) | `REST_SOURCE_LIMITS.itemsMax`, loader `LIMITS` |
| Nesting | 64, checked on the text before parsing | both |
| Time | 15 s per fetch, all hops | both |
| Redirects | 3, same host only, https only | both |
| Text value / JSON text | 10,000 characters | both |
| List field | 200 values | both |
| Fields | 64 | Stacki |
| Lists offered | 20, 4 levels deep | Stacki |
| Refresh | once per 30 s per source | Stacki |
| Key value | 4,096 visible ASCII characters, one line | Stacki |

`restLoaderParity.test.ts` holds the loader's numbers to `REST_SOURCE_LIMITS`.

## Pagination: deferred

v1 makes **one request**. "Next link in the reply" and `?page=` pagination are not built: each needs its own
bounds (pages, items, total bytes, time across pages) on both sides and a parity test of its own, and the item cap
(5,000) and size cap (8 MB) already bound a single reply. An API that pages shows its first page; the step's item
count says how many items arrived.

## Build behaviour (the generated loader)

- https only; the host is the one the source was added with. A redirect to another host (or to http) is refused and
  the key never follows it; a same-host redirect is followed (the key is sent again, to the same host).
- JSON only: `application/json`, `+json`, or `text/plain`/untyped that starts like JSON. A web page says so.
- 401 or 403: "The API refused the key (401). Check the key in .env." The key is never in a message or log line;
  neither is the address's query (a query key lives there). Errors name the host only.
- **Keep last good** (plan decision 5): when the fetch fails (or the key is not set), the loader keeps the rows
  Astro's store kept from the last run and logs when they were fetched (`meta`); with an empty store (a clean CI
  build, or the first build after any content config change, facts §3 row 4) it uses the snapshot; with neither,
  the build fails naming the host.
- Rows the schema refuses fail the build loudly: that is a change to fix, not a fetch to retry.

### What the loader cannot do

Stacki's own fetch (sample, add, Refresh) goes through safeFetch: every address the name resolves to is checked
(no loopback, private, link-local, metadata or other special ranges) and the connection is pinned to a checked
address (no DNS rebinding). **The generated loader cannot do that.** Site code has no hook into Node's connection
without a dependency, and Astro's build runs wherever the site builds. It pins the **host name**, refuses other
hosts and http, and bounds time and size; it does not stop a name that later resolves to a private address. That
matters little at build (the site owner chose the address and runs the build), and Stacki refuses private and
local addresses when the source is added (decision 6: local and http sources are blocked in v1).

## Stacki's side

- Desktop main only, on its own channel (`cmsRest:request`): the typed key crosses renderer → main once (sample,
  add) and never comes back; main reads a saved key from the project's env files by name.
- Add: plan (revision) → key saved to `.env` through the Secrets store (refused when Git tracks `.env`; a warning
  toast with **Add .env to .gitignore** when Git does not ignore it) → rows fetched with the saved key → config,
  loader, `.env.example` and snapshot written as **one undo step** → cache written → the dev server reloads only
  `stacki-rest` collections (`/__avb/refresh` with `{ loaders: ['stacki-rest'] }`).
- The `.env` line is never in an undo step: a secret is never held in memory for an undo. Undoing an add leaves
  the key in `.env`; Remove source asks (off by default) whether to delete it.
- Refresh: one per 30 s per source (an add counts as one), updates the cache and the snapshot (not an undo step: it
  is the source's own data arriving), marks the rows stale when it fails, and says why in a toast.
- Edit connection reads the source back from the config (`fields` option) and opens on a fresh sample with the
  saved key; Replace types a new one into the same variable.
- The AI panel never lists `.env` or `.stacki/preview/` files; the content config reader evaluates the config with
  no environment values, and never runs `load()`.

## Tests

| Suite | Covers |
|---|---|
| `test/shared/properties/cmsSources/rest/restKey.test.ts` | Header, parameter and `.env` names (CRLF, reserved, `PUBLIC_`), key values, generated names |
| `…/rest/restPick.test.ts` | List paths, field kinds and bounds, prototype keys, ids, the item cap, the depth bound (a million-deep reply), detection and suggestions |
| `…/rest/restSourceContract.test.ts` | Every request and answer, each bad shape; snapshot files |
| `…/rest/restLoaderParity.test.ts` | Loader vs Stacki on a corpus and 2,000 seeded replies; limits; descriptor; redirects; content types; 401; size; missing and `PUBLIC_` keys; last good via store and snapshot; no data fails; strict TypeScript |
| `test/electron/content/sources/rest/restSourceService.test.ts` | The local HTTPS API through safeFetch's seams: lists, nested, query and header keys, 401 without echo, web page, oversize, too deep, slow, other host refused, same host followed, 6,000 items; add/list/refresh/stale/edit/remove; key never in project files, logs or refusals |
| `…/rest/restSourceBuild.test.js` | Real `astro build` (7; 5 and 6 via `STACKI_ASTRO_NODE_MODULES`) with and without a key, warm-store keep, snapshot fallback, no data fails, key never in `dist/` |
| `test/renderer/cms/restSourceStep.test.js` | The step, review (masked key), add, `.gitignore` warning, Edit connection (Saved in .env / Replace), Remove choices, in jsdom |
| `test/renderer/cms/cmsTableReadOnly.test.js` | Refresh off with its reason where there is no channel |
| `test/integration/restSourceFlow.js` | The built app: step, field mapping, review, table with Refresh and its stale state (screenshots; outside the gate) |
