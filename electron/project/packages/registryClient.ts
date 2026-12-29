// The public npm registry and its services, reached only through safeFetch (docs/safe-fetch.md) and only once the
// person allowed it for this project (plan 4.1). What leaves the computer is the least that answers the question:
// package names for "Check for updates" and "Add a package", names and installed versions for the security check
// (a list Stacki builds itself; never `npm audit`, which can send the project's name, its dependency tree,
// platform and tool versions). No project file, path, name, registry password or header of the person's is ever
// sent; safeFetch's fixed headers say only that it is Stacki. Every reply is bounded and parsed before use.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { SearchHit } from '../../../shared/properties/packages/packagesContract';
import { packageName } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import {
  parseAdvisories,
  parseLatestManifest,
  parsePackument,
  parsePublishedVersions,
  type PackumentFacts,
  parseSearchPage,
  parseWeeklyDownloads,
  type LatestManifest,
  type RegistryAdvisory,
} from '../../../shared/properties/packages/registryReplies';
import type { PublishedVersion } from '../../../shared/properties/packages/testedVersions';
import type { SafeFetch } from '../../lib/safeFetch/safeFetch';

export const REGISTRY_ORIGIN = 'https://registry.npmjs.org';
export const DOWNLOADS_ORIGIN = 'https://api.npmjs.org';

export const REGISTRY_LIMITS = {
  /** One registry request, everything included (safeFetch's own ceiling is 15 s). */
  requestMs: 15_000,
  /** Requests in flight at once for "Check for updates": safeFetch allows four per host. */
  parallelMax: 4,
  /** The whole update check: past it, the rest is "Not checked" rather than a long wait. */
  checkMsMax: 90_000,
} as const satisfies Record<string, number>;

export type RegistryFailure = 'offline' | 'registry';

/** `@scope/name` is one path segment to the registry: its slash is escaped, as npm's own client does. */
export function registryPath(name: string): string {
  return packageName(name).replaceAll('/', '%2f');
}

function failureOf(code: string): RegistryFailure {
  return code === 'dns-failure' || code === 'connect-failure' || code === 'timeout' || code === 'tls-failure' ? 'offline' : 'registry';
}

async function getJson(fetch: SafeFetch, url: string, bytesMax: number): Promise<Result<unknown, RegistryFailure>> {
  const reply = await fetch({
    url,
    expect: 'json',
    // The registry answers in place; a redirect (to another host or anywhere) is refused rather than followed, so a
    // name is only ever sent to the two hosts this file names.
    redirects: 'report',
    statuses: 'success',
    body: { mode: 'whole', bytesMax },
    secretHeaders: [],
    reach: 'public',
    timeoutMs: REGISTRY_LIMITS.requestMs,
  });
  if (!reply.ok) {
    return err(failureOf(reply.error.code));
  }
  if (reply.value.status < 200 || reply.value.status > 299) {
    return err('registry');
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(reply.value.body));
    return ok(parsed);
  } catch {
    return err('registry');
  }
}

export class RegistryClient {
  constructor(private readonly fetch: SafeFetch) {}

  /** The newest published version's manifest. */
  async latest(name: string): Promise<Result<LatestManifest, RegistryFailure>> {
    const reply = await getJson(this.fetch, `${REGISTRY_ORIGIN}/${registryPath(name)}/latest`, PACKAGES_LIMITS.registryReplyBytesMax);
    if (!reply.ok) {
      return reply;
    }
    try {
      return ok(parseLatestManifest(reply.value, name));
    } catch {
      return err('registry');
    }
  }

  /** The registry's search, best first; what is typed is sent, nothing else. */
  async search(text: string): Promise<Result<readonly SearchHit[], RegistryFailure>> {
    assert(text.length > 0, 'A search names something');
    assert(text.length <= PACKAGES_LIMITS.searchCharsMax, 'A search is bounded');
    const query = new URLSearchParams({ text, size: String(PACKAGES_LIMITS.searchResultsMax) });
    const reply = await getJson(this.fetch, `${REGISTRY_ORIGIN}/-/v1/search?${query.toString()}`, PACKAGES_LIMITS.registryReplyBytesMax);
    if (!reply.ok) {
      return reply;
    }
    try {
      return ok(parseSearchPage(reply.value));
    } catch {
      return err('registry');
    }
  }

  /**
   * When the package was first published and its README's summary, from its full document (only that document has
   * them). One request, for the one package being looked at; a document over its bound means a long history, so
   * neither is known (the package is not "very new", and the details show no summary).
   */
  async packument(name: string, now: number): Promise<Result<PackumentFacts, RegistryFailure>> {
    const reply = await this.fetch({
      url: `${REGISTRY_ORIGIN}/${registryPath(name)}`,
      expect: 'json',
      redirects: 'report',
      statuses: 'success',
      body: { mode: 'whole', bytesMax: PACKAGES_LIMITS.packumentBytesMax },
      secretHeaders: [],
      reach: 'public',
      timeoutMs: REGISTRY_LIMITS.requestMs,
    });
    if (!reply.ok) {
      return reply.error.code === 'too-large' ? ok({ created: undefined, readme: undefined }) : err(failureOf(reply.error.code));
    }
    if (reply.value.status < 200 || reply.value.status > 299) {
      return err('registry');
    }
    try {
      const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(reply.value.body));
      return ok(parsePackument(parsed, name, now));
    } catch {
      return err('registry');
    }
  }

  /** Every published version with the Astro it asks for, from the full document: only that lists more than the newest. */
  async publishedVersions(name: string): Promise<Result<readonly PublishedVersion[], RegistryFailure>> {
    const reply = await getJson(this.fetch, `${REGISTRY_ORIGIN}/${registryPath(name)}`, PACKAGES_LIMITS.packumentBytesMax);
    if (!reply.ok) {
      return reply;
    }
    try {
      return ok(parsePublishedVersions(reply.value, name));
    } catch {
      return err('registry');
    }
  }

  /** Downloads last week; undefined when the service has no count. */
  async weeklyDownloads(name: string): Promise<Result<number | undefined, RegistryFailure>> {
    const reply = await getJson(this.fetch, `${DOWNLOADS_ORIGIN}/downloads/point/last-week/${packageName(name)}`, 64 * 1024);
    return reply.ok ? ok(parseWeeklyDownloads(reply.value)) : reply;
  }

  /** Newest versions for many packages, a few at a time and within one overall bound; a miss is just left out. */
  async latestMany(
    names: readonly string[],
    budgetMs: number = REGISTRY_LIMITS.checkMsMax,
    now: () => number = Date.now,
  ): Promise<{ readonly found: ReadonlyMap<string, LatestManifest>; readonly failed: ReadonlySet<string>; readonly offline: boolean }> {
    assert(names.length <= PACKAGES_LIMITS.latestChecksMax, 'An update check is bounded');
    const found = new Map<string, LatestManifest>();
    const failed = new Set<string>();
    assert(budgetMs > 0, 'latestMany: a check has time to run');
    assert(budgetMs <= REGISTRY_LIMITS.checkMsMax, 'latestMany: no longer than an update check');
    const deadline = now() + budgetMs;
    let offline = 0;
    let next = 0;
    const worker = async (): Promise<void> => {
      // Each worker takes the next name until none is left or the overall bound passed.
      while (next < names.length) {
        const name = names[next];
        next += 1;
        if (name === undefined) {
          break;
        }
        if (now() > deadline) {
          failed.add(name);
          continue;
        }
        const reply = await this.latest(name);
        if (reply.ok) {
          found.set(name, reply.value);
        } else {
          failed.add(name);
          offline += reply.error === 'offline' ? 1 : 0;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(REGISTRY_LIMITS.parallelMax, names.length) }, worker));
    assert(found.size + failed.size === names.length, 'Every name is answered or failed');
    return { found, failed, offline: names.length > 0 && offline === names.length };
  }

  /** npm's advisory service: the warnings for these installed versions (name → versions), public packages only. */
  async advisories(versions: ReadonlyMap<string, readonly string[]>): Promise<Result<ReadonlyMap<string, readonly RegistryAdvisory[]>, RegistryFailure>> {
    const question: Record<string, readonly string[]> = Object.fromEntries(versions);
    const body = new TextEncoder().encode(JSON.stringify(question));
    const reply = await this.fetch({
      url: `${REGISTRY_ORIGIN}/-/npm/v1/security/advisories/bulk`,
      expect: 'json',
      redirects: 'report',
      statuses: 'success',
      body: { mode: 'whole', bytesMax: PACKAGES_LIMITS.advisoryReplyBytesMax },
      secretHeaders: [],
      reach: 'public',
      timeoutMs: REGISTRY_LIMITS.requestMs,
      postJson: body,
    });
    if (!reply.ok) {
      return err(failureOf(reply.error.code));
    }
    if (reply.value.status !== 200) {
      return err('registry');
    }
    try {
      const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(reply.value.body));
      return ok(parseAdvisories(parsed, new Set(versions.keys())));
    } catch {
      return err('registry');
    }
  }
}
