# safeFetch

The one guarded fetch for links Stacki opens itself, in Node: Desktop's main process and the Studio server.
Callers today:

| Caller | File | `expect` | `reach` |
|---|---|---|---|
| Page-template JSON/Sanity sampler | `electron/content/dataSample.ts` | `json` | `public-or-loopback` (JSON link), `public` (Sanity) |
| Video link previews | `electron/content/linkPreview.ts` | `html`, `json`, `image` | `public` |
| Images in pasted HTML (rich text from Google Docs, Word, the web), Desktop and Studio | `electron/lib/pasteImages/remoteImage.ts` | `image` | `public` |
| Fonts screen online catalog and previews | `electron/project/fonts/fontOnline.ts` | `json`, `font` | `public` |
| Packages screen registry client (docs/packages.md) | `electron/project/packages/registryClient.ts` | `json` | `public` |
| RSS/Atom feed source (docs/cms-sources-feed.md) | `electron/content/sources/feed/feedFetch.ts` | `feed` | `public` |

The three web CMS sources (docs/cms-sources.md) call it too, with `reach: 'public'`: the Google Sheet or CSV link
(`electron/content/sources/sheet/sheetFetch.ts`), the REST API (`electron/content/sources/rest/restFetch.ts`) and the feed
above. Their generated loaders run in the site, not through safeFetch (see the end of this page).

A link someone pasted is hostile until proven otherwise: in hosted Studio the server shares a machine and network
with other services, and on Desktop a link can point at a router, a cloud metadata service or a developer's own
admin port. safeFetch makes sure a pasted link reaches **a public https site and nothing else**, and that the reply
stays inside fixed bounds.

## Where it lives

| Part | File |
|---|---|
| Entry point (production seams only) | `electron/lib/safeFetch/safeFetch.ts` |
| Orchestration: parse, queue, hops, redirects, content checks | `electron/lib/safeFetch/safeFetcher.ts` |
| Resolve once, check every address, connect to a checked address | `electron/lib/safeFetch/connection.ts` |
| One GET over that socket, fixed headers | `electron/lib/safeFetch/hop.ts` |
| Streaming body read, decode caps | `electron/lib/safeFetch/responseBody.ts` |
| Concurrency and rate limits | `electron/lib/safeFetch/admission.ts` |
| Limits | `electron/lib/safeFetch/safeFetchLimits.ts` (and `FETCH_TARGET_LIMITS`, `FETCH_HEADER_LIMITS` beside their parsers) |
| Link parsing (`ValidatedUrl`, `ValidatedHost`) | `shared/properties/safeFetch/fetchTarget.ts` |
| IP ranges | `shared/properties/safeFetch/ipAddress.ts` |
| Credential headers | `shared/properties/safeFetch/fetchHeaders.ts` |
| Expected content: Accept, media types, sniffing | `shared/properties/safeFetch/contentKinds.ts` |
| Problem codes and sentences | `shared/properties/safeFetch/fetchProblem.ts`, `shared/properties/i18n/messages/*/safeFetch.ts` |
| Test seams | `electron/lib/safeFetch/safeFetchTesting.ts`, `test/helpers/safeFetchServer.ts` |

Node built-ins only (`node:dns`, `node:net`, `node:tls`, `node:http`, `node:zlib`); no dependency. The Studio server
uses the same files through `studio/scripts/shared-source.json`.

## How to use it

```ts
import { safeFetch, SAFE_FETCH_LIMITS } from '../lib/safeFetch/safeFetch';
import { describeFetchProblem } from '../../shared/properties/safeFetch/fetchProblem';

const reply = await safeFetch({
  url,                                   // Text as typed; parsed and checked inside.
  expect: 'csv',                         // csv | feed | font | html | image | json | text
  redirects: 'follow',                   // or 'report': a 3xx comes back with its Location, unfollowed
  statuses: 'success',                   // or 'any': non-2xx comes back with up to 64 KB of body
  body: { mode: 'whole', bytesMax: SAFE_FETCH_LIMITS.bodyBytesMax }, // or 'prefix': the first bytesMax bytes
  secretHeaders: [{ name: 'Authorization', value: `Bearer ${token}` }], // read by the caller from the project's .env
  reach: 'public',                       // or 'public-or-loopback' (see below)
  timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs,
});
if (!reply.ok) {
  throw new DescribedError(describeFetchProblem(reply.error)); // Plain sentence + i18n reference, never the link.
}
```

Every option is required: a caller states its bounds at the call site instead of inheriting a default. Bounds above
the module's limits are programmer errors and assert. The module never reads secrets itself; the caller passes the
values it read (`readProjectEnv`) and they never leave the process.

## The rules

| Threat | Rule |
|---|---|
| Wrong scheme | `https:` only. `http`, `ftp`, `file`, `data`, `blob`, `ws`, `javascript` are `blocked-scheme`. |
| Credentials in the link | Any `@` in the authority is `credentials-in-address`, including `https://good.example@evil.example` and an empty `https://@host`. |
| Confusing text | Control characters, spaces, tabs and backslashes anywhere are `bad-address`: the URL parser would silently drop or reinterpret them. Links over 4096 characters too. |
| Ports | The scheme's default (443), or 1024–65535. Lower ports are other protocols' services (`blocked-port`). |
| Private IP literals | After the URL parser normalises them (`2130706433`, `0x7f.1`, `0177.0.0.1`, `127.1` all become `127.0.0.1`), literals are judged by the ranges below. Zone ids (`[fe80::1%25en0]`) are refused by the parser. |
| Private names | `localhost`, `*.localhost`, `*.local`, `*.internal` (incl. `metadata.google.internal`), `home.arpa`, `lan`, `intranet`, `corp`, `test`, `invalid`, `example`, `onion`, and any single-label name. |
| International names | Kept and shown in their ASCII (punycode) form, e.g. `xn--xample-2of.com`, so a lookalike is visible. |
| SSRF through DNS | The name is resolved **once per hop** by safeFetch. Every answer (not just the first) must be public; otherwise `blocked-address`, before any connection. |
| DNS rebinding | safeFetch opens the socket itself, to one of the addresses it just checked, and hands that socket to Node's HTTP client. Nothing resolves the name again. TLS uses the name for SNI and checks the certificate against the name, not the address. |
| Redirects | Followed by hand, at most 3 after the first request. Each hop is parsed and resolved and checked again from scratch. Only https, never to this computer. A request carrying secret headers refuses any redirect to another origin (`bad-redirect`); without secrets, crossing sites is allowed (a Google Sheets export lands on `*.googleusercontent.com`). Cookies are never sent or kept. |
| Headers sent | Fixed: `Host`, `Accept` (per expected content), `Accept-Encoding: gzip, deflate, br`, `User-Agent: Stacki (+https://stacki.build)` (nothing about the person, project or machine), `Connection: close`. Plus the caller's secret headers: at most 4, names `[A-Za-z][A-Za-z0-9-]*` up to 64, never a reserved name (Host, Cookie, Content-Length, Transfer-Encoding, Proxy-\*, Sec-\*, X-Forwarded-\*, If-\*...), values visible ASCII/space/tab up to 8192 (no CR, LF or NUL: no header injection). |
| Size | Body bound per request (≤ 8 MB decoded), checked while streaming; a declared `Content-Length` over it fails at once. Encoded bytes are capped at the same bound. |
| Decompression bombs | Decoded bytes are counted against the bound; past 1 MB decoded, more than 200× the encoded size is `too-large`. One encoding only (`gzip`, `deflate`, `br`). |
| Time | Connect (DNS, TCP, TLS) 5 s per hop; total 15 s across the queue, every hop and the body. A slow drip or a silent server ends at the deadline. |
| Response headers | 16 KB for the status line and headers (Node's parser), at most 100 header lines; more is `bad-response`. |
| Content | Each `expect` has an allowlist of media types and a sniff of the first 1 KB: JSON starts with `{` or `[`; feeds with `<`; CSV/text/HTML contain no NUL; images match their magic bytes; fonts start with the WOFF2 or WOFF tag; anything that starts like an HTML page when data was expected is `bad-content-type` (`web-page`). JSON, CSV and feeds may come as `text/plain` or untyped if the sniff agrees (static hosts do that). |
| Load | 8 requests in flight in all, 4 per host, a queue of 64 (then `busy`), and 60 requests per host per 10 s (then `rate-limited`). Redirect hops reuse the first host's slot. |
| Logs | Host names and problem codes only. Never a path, query string, header, or body: links and headers carry tokens. Problem sentences never include the link either. |
| Errors | A closed union (`FetchProblem`): `bad-address`, `bad-content-type`, `bad-header`, `bad-redirect`, `bad-response`, `blocked-address`, `blocked-port`, `blocked-scheme`, `busy`, `connect-failure`, `credentials-in-address`, `dns-failure`, `http-status`, `rate-limited`, `timeout`, `tls-failure`, `too-large`, `too-many-redirects`. Each has one sentence in the `safeFetch` i18n namespace (18 languages). Assertion failures are never turned into problems. |

### Blocked IP ranges

IPv4: `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8` (loopback), `169.254/16` (link-local and the metadata service
`169.254.169.254`), `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.88.99/24`, `192.168/16`, `198.18/15`,
`198.51.100/24`, `203.0.113/24`, `224/4`, `240/4`.

IPv6: everything outside global unicast `2000::/3` (so `::1`, `::`, `fc00::/7`, `fe80::/10`, `ff00::/8`,
IPv4-mapped `::ffff:0:0/96` even when the IPv4 part is public, IPv4-compatible `::/96`, `100::/64`), and inside it
`2001::/23` (incl. Teredo), `2001:db8::/32`, `2002::/16` (6to4), `3fff::/20`. NAT64 `64:ff9b::/96` is judged by its
embedded IPv4 address (IPv6-only networks reach IPv4 sites that way); `64:ff9b:1::/48` is refused.

Only canonical text is read (what the URL parser and getaddrinfo produce); anything else is treated as blocked.

## This computer: the Desktop-only exception

`reach: 'public-or-loopback'` lets a link reach `localhost`, `127.0.0.0/8` or `::1`, over `http` or `https`, on any
port, with no redirects followed. Every address `localhost` resolves to must be loopback. It is honoured **only in
Desktop's main process** (`process.versions.electron` is set); everywhere else, the Studio server included, the
request is treated as `public` and loopback is `blocked-address`.

Only one caller asks for it: the page-template sampler's JSON link, because the template form has always accepted
`http://` links and a developer's own API (`http://localhost:4000/posts`) is a real flow. Sanity samples, link
previews and the CMS data sources (sheet link, REST, RSS) use `public`: local and `http` sources are blocked in v1.

## Test seams

Tests need to reach a local server under a public name, with a certificate from a throwaway CA. The seams are a
resolver (name → addresses), a dialer (checked address → where to connect) and a CA. They exist only through
`electron/lib/safeFetch/safeFetchTesting.ts`, which:

- asserts `STACKI_SAFE_FETCH_TEST_SEAMS=1` (set by `test/helpers/safeFetchServer.ts`, never by the app) and that it is
  not running inside Electron, so a seam can never be active in Desktop;
- is imported by no source file: `test/electron/lib/safeFetch/safeFetch.test.ts` scans `electron/`, `shared/`,
  `src/` and `studio/src/` and fails if one does.

The production entry point (`safeFetch.ts`) takes no options at all. The test CA and leaf certificate are in
`test/fixtures/safeFetch/certificates.json` (stored as JSON because `*.pem` is ignored by Git).

## Deliberately not supported (v1)

- **Methods other than GET, except a JSON POST.** `postJson` (bytes, at most `postBodyBytesMax`, 1 MB) sends one
  `application/json` body with POST, for npm's advisory service. It must use `redirects: 'report'` (asserted): a
  redirect comes back unfollowed, so the body never reaches a second site. Other methods and body types (forms,
  GraphQL with credentials) are still not expressible.
- **Cookies, sessions, HTTP auth challenges, client certificates, proxies.** Corporate proxies and `HTTP(S)_PROXY`
  are not used (Node's `fetch` in the main process never used them either).
- **The operating system's certificate store.** Node's bundled roots are used, as before. A network that intercepts
  TLS with its own root needs `NODE_EXTRA_CA_CERTS`.
- **HTTP/2, keep-alive, connection reuse.** One connection per hop, closed after it.
- **Caching and conditional requests** (`ETag`, `If-Modified-Since`). The reserved `If-*` header names are refused;
  conditional GET for refreshes would be added as a typed option, not as a caller header.
- **`http://` anywhere but this computer on Desktop**, local networks, and IP addresses in private ranges.
- **Streaming the body to the caller.** The reply is bounded and returned whole (or as a prefix).
- **Character sets.** The body is bytes; callers decode (UTF-8 throughout today).

### Pasted images

A paste's hosted images are fetched with `expect: 'image'`, `redirects: 'follow'`, no secret headers and `reach:
'public'` (never this computer, not even on Desktop). Each asks for at most the smaller of what the paste has left
(`PASTE_IMPORT_LIMITS`) and safeFetch's body bound (8 MB), and for at most 15 s or what is left of the paste's 45 s;
a paste holds at most 30 images and fetches 4 at once (`PASTE_STORE_LIMITS`, within the 4 per-host slots). Images
carried in the paste itself (`data:` URIs, clipboard files) are decoded by the editor within the same bounds and never
fetched. After safeFetch, the bytes must still be a whole raster image (`rasterImage.ts`; never SVG). An image that
cannot be fetched is left out exactly as before: the paste reports it as not brought in.

## Known gaps outside safeFetch

- Build-time loaders in a site (`src/loaders/*.ts`) run in the site's own Node, not through safeFetch; they enforce
  https, time, size and content type themselves. Private-address blocking is not needed there: the site owner chose
  the URL.
