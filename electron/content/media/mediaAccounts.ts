// "Connect with Cloudflare" and "Connect with Bunny" (shared/properties/mediaAccounts.ts
// says why these take one pasted key rather than a sign-in). With that key this
// module lists what the person can connect and, once they choose, derives the
// connection and its keys. It uses only fetch and Web Crypto, so the Studio
// server and its Worker run it as Desktop's main process does.
//
// Cloudflare, as https://developers.cloudflare.com/r2/api/tokens/ documents it:
// an R2 S3 key pair is derived from an API token. The access key ID is the
// token's id; the secret access key is the SHA-256 of the token's value. The
// token is verified at `/user/tokens/verify`, accounts are listed at
// `/accounts`, buckets at `/accounts/{id}/r2/buckets`, and a bucket's public
// address is read from its custom domains, else its r2.dev managed domain.
//
// Bunny (https://docs.bunny.net/api-reference/core/storage-zone/list-storage-zones):
// the account API key lists storage zones at api.bunny.net/storagezone, each
// with its password (what the Storage API takes), region and linked pull zones.

import { assert } from '../../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { described } from '../../../shared/properties/i18n/messageRef';
import {
  MEDIA_ACCOUNT_LIMITS,
  bunnyRegionOf,
  type BunnyZoneChoice,
  type CloudflareAccountChoice,
  type CloudflareBucketChoice,
  type MediaAccountChoices,
  type MediaAccountConnect,
  type MediaAccountKey,
} from '../../../shared/properties/mediaAccounts';
import { parseMediaConnectionDraft, type MediaConnectionDraft } from '../../../shared/properties/mediaHosting';
import { MEDIA_HTTP_LIMITS, MediaHostError, expectOk, readListing, readText, send, statusProblem, type MediaFetch } from './mediaHttp';

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
const BUNNY_API = 'https://api.bunny.net';
// Buckets whose public address is looked up (two requests each); past this the
// person types the address, rather than one connect costing hundreds of calls.
const PUBLIC_URL_LOOKUPS_MAX = 50;

export async function discoverMediaAccounts(fetcher: MediaFetch, key: MediaAccountKey): Promise<MediaAccountChoices> {
  switch (key.provider) {
    case 'r2':
      await verifyCloudflareToken(fetcher, key.token);
      return { provider: 'r2', accounts: await cloudflareAccounts(fetcher, key.token) };
    case 'bunny':
      return { provider: 'bunny', zones: (await bunnyZones(fetcher, key.apiKey)).map((zone) => zone.choice) };
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

/** The connection the chosen bucket or zone makes, with keys derived here; parsed as any draft is. */
export async function accountConnectionDraft(fetcher: MediaFetch, connect: MediaAccountConnect): Promise<MediaConnectionDraft> {
  switch (connect.provider) {
    case 'r2': {
      const tokenId = await verifyCloudflareToken(fetcher, connect.token);
      return parseMediaConnectionDraft({
        kind: 'r2',
        label: connect.label,
        accountId: connect.accountId,
        bucket: connect.bucket,
        publicBaseUrl: connect.publicBaseUrl,
        secret: { kind: 'keyPair', ...(await bucketKeysFromToken({ id: tokenId, value: connect.token })) },
      });
    }
    case 'bunny': {
      const zone = (await bunnyZones(fetcher, connect.apiKey)).find((entry) => entry.choice.name === connect.storageZone);
      if (zone === undefined) {
        throw new MediaHostError(described('cmsBackend.media.bunnyNoZone', { name: connect.storageZone }), 404);
      }
      return parseMediaConnectionDraft({
        kind: 'bunny',
        label: connect.label,
        storageZone: zone.choice.name,
        region: zone.choice.region,
        publicBaseUrl: connect.publicBaseUrl,
        secret: { kind: 'accessKey', accessKey: zone.password },
      });
    }
    default: {
      const exhaustive: never = connect;
      return exhaustive;
    }
  }
}

/** R2's S3 key pair for an API token, as Cloudflare documents it. */
export async function bucketKeysFromToken(token: {
  readonly id: string;
  readonly value: string;
}): Promise<{ readonly accessKeyId: string; readonly secretAccessKey: string }> {
  assert(token.id.length > 0, 'A token has an id');
  assert(token.value.length > 0, 'A token has a value');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token.value));
  const secretAccessKey = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  assert(secretAccessKey.length === 64, 'The secret is a hex SHA-256');
  return { accessKeyId: token.id, secretAccessKey };
}

// --- Cloudflare ------------------------------------------------------------------

async function cloudflare(fetcher: MediaFetch, token: string, path: string): Promise<unknown> {
  return field(await cloudflareReply(fetcher, token, path), 'result');
}

/** The whole reply: a list says in `result_info` where its next page starts. */
async function cloudflareReply(fetcher: MediaFetch, token: string, path: string): Promise<unknown> {
  const response = await send(fetcher, {
    method: 'GET',
    url: `${CLOUDFLARE_API}${path}`,
    // i18n-ignore: HTTP header value, not interface text.
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    timeoutMs: MEDIA_HTTP_LIMITS.requestTimeoutMs,
  });
  await expectOk(response, (status, body) => statusProblem(status, cloudflareError(body)));
  const body: unknown = JSON.parse(await readText(response));
  if (field(body, 'success') !== true) {
    throw new MediaHostError(described('cmsBackend.media.cloudflareRefused', { detail: cloudflareError(JSON.stringify(body)) }), response.status);
  }
  return body;
}

/** The token's id, once Cloudflare says the token is active. */
async function verifyCloudflareToken(fetcher: MediaFetch, token: string): Promise<string> {
  const result = await cloudflare(fetcher, token, '/user/tokens/verify');
  const id = field(result, 'id');
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{8,128}$/.test(id)) {
    throw new MediaHostError(described('cmsBackend.media.cloudflareNoToken'), 0);
  }
  if (field(result, 'status') !== 'active') {
    throw new MediaHostError(described('cmsBackend.media.cloudflareInactive'), 0);
  }
  return id;
}

async function cloudflareAccounts(fetcher: MediaFetch, token: string): Promise<readonly CloudflareAccountChoice[]> {
  const accounts = await allAccounts(fetcher, token);
  const choices: CloudflareAccountChoice[] = [];
  let lookups = 0;
  for (const account of accounts) {
    const id = field(account, 'id');
    const name = field(account, 'name');
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id) || typeof name !== 'string') {
      continue;
    }
    // An account the token may not use for R2 has no buckets to offer.
    let names: readonly string[];
    try {
      names = await bucketNames(fetcher, token, id);
    } catch {
      continue;
    }
    const buckets: CloudflareBucketChoice[] = [];
    for (const bucket of names) {
      lookups++;
      const publicBaseUrl = lookups <= PUBLIC_URL_LOOKUPS_MAX ? await bucketPublicURL(fetcher, token, id, bucket) : undefined;
      buckets.push({ name: bucket, publicBaseUrl });
    }
    choices.push({ id, name: name || id, buckets });
  }
  return choices;
}

// Every account the token reaches, a page at a time, until a page comes short or repeats.
async function allAccounts(fetcher: MediaFetch, token: string): Promise<readonly unknown[]> {
  const accounts: unknown[] = [];
  const seen = new Set<unknown>();
  for (let page = 1; page <= PLATFORM_LIMITS.arrayLengthMax; page++) {
    const query = page === 1 ? '' : `&page=${page}`;
    const found = list(await cloudflare(fetcher, token, `/accounts?per_page=${MEDIA_ACCOUNT_LIMITS.accountsPageSize}${query}`));
    const fresh = found.filter((account) => !seen.has(field(account, 'id')));
    for (const account of fresh) {
      seen.add(field(account, 'id'));
      accounts.push(account);
    }
    if (found.length < MEDIA_ACCOUNT_LIMITS.accountsPageSize || fresh.length === 0) {
      break;
    }
  }
  return accounts;
}

// Every bucket of an account, following the host's cursor to its end.
async function bucketNames(fetcher: MediaFetch, token: string, accountId: string): Promise<readonly string[]> {
  const names: string[] = [];
  const cursors = new Set<string>();
  let query = '';
  for (let page = 0; page < PLATFORM_LIMITS.arrayLengthMax; page++) {
    const reply = await cloudflareReply(fetcher, token, `/accounts/${accountId}/r2/buckets?per_page=${MEDIA_ACCOUNT_LIMITS.bucketsPageSize}${query}`);
    for (const bucket of list(field(field(reply, 'result'), 'buckets'))) {
      const name = field(bucket, 'name');
      if (typeof name === 'string' && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name)) {
        names.push(name);
      }
    }
    const cursor = field(field(reply, 'result_info'), 'cursor');
    // A host that hands out a cursor it already gave is not moving on.
    if (typeof cursor !== 'string' || cursor === '' || cursors.has(cursor)) {
      break;
    }
    cursors.add(cursor);
    query = `&cursor=${encodeURIComponent(cursor)}`;
  }
  return [...new Set(names)];
}

// A custom domain first (what a site should link to), else the r2.dev domain
// when it is switched on; undefined when the bucket is not public.
async function bucketPublicURL(fetcher: MediaFetch, token: string, accountId: string, bucket: string): Promise<string | undefined> {
  const base = `/accounts/${accountId}/r2/buckets/${bucket}/domains`;
  try {
    const custom = list(field(await cloudflare(fetcher, token, `${base}/custom`), 'domains'));
    const enabled = custom.find((domain) => field(domain, 'enabled') === true && typeof field(domain, 'domain') === 'string');
    const domain = enabled === undefined ? undefined : field(enabled, 'domain');
    if (typeof domain === 'string' && hostname(domain)) {
      return `https://${domain}`;
    }
    const managed = await cloudflare(fetcher, token, `${base}/managed`);
    const managedDomain = field(managed, 'domain');
    return field(managed, 'enabled') === true && typeof managedDomain === 'string' && hostname(managedDomain) ? `https://${managedDomain}` : undefined;
  } catch {
    // A token without the domain permission still connects; the person types the address.
    return undefined;
  }
}

function cloudflareError(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    const [first] = list(field(parsed, 'errors'));
    const message = field(first, 'message');
    // i18n-ignore: The host's own words, appended to the translated sentence.
    return typeof message === 'string' ? ` Cloudflare said: ${message.slice(0, 200)}` : '';
  } catch {
    return '';
  }
}

// --- Bunny -------------------------------------------------------------------------

interface BunnyZone {
  readonly choice: BunnyZoneChoice;
  readonly password: string;
}

async function bunnyZones(fetcher: MediaFetch, apiKey: string): Promise<readonly BunnyZone[]> {
  const response = await send(fetcher, {
    method: 'GET',
    url: `${BUNNY_API}/storagezone`,
    headers: { AccessKey: apiKey, accept: 'application/json' },
    timeoutMs: MEDIA_HTTP_LIMITS.requestTimeoutMs,
  });
  await expectOk(response, (status) => (status === 401 ? described('cmsBackend.media.bunnyRefusedKey') : statusProblem(status)));
  // Every zone the account has, in one reply: read whole.
  const body: unknown = JSON.parse(await readListing(response));
  const zones: BunnyZone[] = [];
  for (const zone of list(body)) {
    const name = field(zone, 'Name');
    const password = field(zone, 'Password');
    const region = bunnyRegionOf(field(zone, 'Region'));
    if (field(zone, 'Deleted') === true || typeof name !== 'string' || typeof password !== 'string' || password === '' || region === undefined) {
      continue;
    }
    zones.push({ choice: { name, region, publicBaseUrl: pullZoneURL(field(zone, 'PullZones')) }, password });
  }
  return zones;
}

// A custom hostname with a certificate first, else the pull zone's own b-cdn.net one.
function pullZoneURL(pullZones: unknown): string | undefined {
  const hostnames = list(pullZones).flatMap((zone) => list(field(zone, 'Hostnames')));
  const usable = hostnames.filter((entry) => typeof field(entry, 'Value') === 'string' && hostname(String(field(entry, 'Value'))));
  const custom = usable.find((entry) => field(entry, 'IsSystemHostname') !== true && field(entry, 'HasCertificate') === true);
  const system = usable.find((entry) => field(entry, 'IsSystemHostname') === true);
  const chosen = custom ?? system;
  return chosen === undefined ? undefined : `https://${String(field(chosen, 'Value'))}`;
}

// --- Reading host JSON ---------------------------------------------------------------

function field(input: unknown, name: string): unknown {
  return typeof input === 'object' && input !== null && !Array.isArray(input) ? Reflect.get(input, name) : undefined;
}

function list(input: unknown): readonly unknown[] {
  return Array.isArray(input) ? input : [];
}

function hostname(value: string): boolean {
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value);
}
