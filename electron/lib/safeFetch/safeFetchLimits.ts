// Every bound safeFetch enforces, in one place beside the code that enforces it (AGENTS.md §10). Why each number is
// what it is: docs/safe-fetch.md, "Limits". A caller may ask for less (a smaller body, a shorter deadline), never more.
export const SAFE_FETCH_LIMITS = {
  /** Decoded bytes of one reply, after gzip/deflate/br: the largest data file Stacki reads (matches the CMS sources). */
  bodyBytesMax: 8 * 1024 * 1024,
  /** Bytes of a POST's JSON body: the advisory question for a large site's few thousand installed versions. */
  postBodyBytesMax: 1024 * 1024,
  /** Decoded bytes per encoded byte, checked once a reply passes `ratioCheckBytesMin`: a decompression bomb. */
  decodeRatioMax: 200,
  ratioCheckBytesMin: 1024 * 1024,
  /** DNS, TCP and the TLS handshake, per hop. */
  connectTimeoutMs: 5_000,
  /** Everything: the queue, every hop, every byte of the body. */
  totalTimeoutMs: 15_000,
  /** The shortest deadline a caller may ask for. */
  totalTimeoutMsMin: 1_000,
  /** Redirects followed after the first request. */
  redirectsMax: 3,
  /** Bytes of the status line and headers together (Node's parser enforces it). */
  responseHeaderBytesMax: 16 * 1024,
  /** Header lines of one reply. */
  responseHeadersMax: 100,
  /** Addresses a name may resolve to; more is refused as a DNS failure, all are checked. */
  resolvedAddressesMax: 32,
  /** Addresses tried, in the resolver's order, before giving up on connecting. */
  addressesTriedMax: 2,
  /** Requests in flight at once, across every host. */
  inFlightMax: 8,
  /** Requests in flight at once to one host. */
  inFlightPerHostMax: 4,
  /** Requests waiting for a slot; more are refused as `busy`, never queued without bound. */
  queueDepthMax: 64,
  /** Requests started to one host per window; more are refused as `rate-limited`. */
  perHostRequestsPerWindowMax: 60,
  rateWindowMs: 10_000,
  /** Hosts remembered for the rate window; the oldest is forgotten first. */
  rateHostsTrackedMax: 256,
} as const satisfies Record<string, number>;
