// Where a sitemap made by code stands, worked out once from what the host sent, so the header, the body and the
// menu agree. Pure, so every state (reading, nothing built yet, building, built, out of date, an earlier build,
// live from the preview) is testable without a screen.
//
// Real data only: the panel shows a list, a count or a file only when it comes from a real sitemap, one the
// running preview served, a build made here, or the output folder's copy from an earlier build. A list worked
// out from the project's files (a result of origin `preview`, or the editor's own estimate) is never shown as the
// sitemap; with nothing real, the panel says so and offers the one way to make it.
import { assert } from '../../../shared/core/assert';
import type { GeneratedReply, GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import type { GeneratedLoad, BuildFreshness } from '../../ui/seo/useGenerated';

/** Which real result is shown: what the host found now (served or built), or the output folder's earlier build. */
export type SitemapVersion = 'result' | 'last-build';

/**
 * How far the shown sitemap can be trusted: `live` (the running preview served it now), `current` (built here and
 * the project has not changed since), `stale` (built here, the project changed since), `earlier` (the output
 * folder's copy from a build made before; its age is known, its match is not).
 */
export type SitemapFreshness = 'live' | 'current' | 'stale' | 'earlier';

/** With nothing real to show, the one way forward. */
export type SitemapNext = 'build' | 'start-preview' | 'desktop' | 'nothing';

/** The build button beside a shown sitemap: there and ready, there and busy, or not offered. */
export type SitemapRebuild = 'ready' | 'busy' | 'none';

export type SitemapStatus =
  | { readonly kind: 'reading' }
  | { readonly kind: 'empty'; readonly next: SitemapNext; readonly building: boolean }
  | {
      readonly kind: 'shown';
      readonly version: SitemapVersion;
      readonly result: GeneratedResult;
      readonly freshness: SitemapFreshness;
      readonly rebuild: SitemapRebuild;
      /** The versions there are to switch between, best first; two at most. */
      readonly versions: readonly SitemapVersion[];
    };

export interface SitemapStatusInput {
  readonly load: GeneratedLoad;
  readonly building: boolean;
  readonly built: BuildFreshness | undefined;
  /** The host can build (Desktop); false in hosted Studio. */
  readonly hostBuilds: boolean;
  /** The host can start the project's preview. */
  readonly hostStarts: boolean;
  /** What the person picked from the menu's versions. */
  readonly picked: SitemapVersion | undefined;
}

/** A result that is the real file: served, built, or an earlier build. A result worked out from files is not. */
export function realResult(result: GeneratedResult | undefined): GeneratedResult | undefined {
  if (result === undefined) {
    return undefined;
  }
  return result.origin === 'preview' ? undefined : result;
}

/** The real versions a reply holds, best first. */
export function versionsOf(reply: GeneratedReply): readonly SitemapVersion[] {
  const versions: SitemapVersion[] = [];
  if (realResult(reply.result) !== undefined) {
    versions.push('result');
  }
  if (realResult(reply.lastBuild) !== undefined) {
    versions.push('last-build');
  }
  assert(versions.length <= 2, 'A result and an earlier build at most');
  return versions;
}

function freshnessOf(result: GeneratedResult, built: BuildFreshness | undefined): SitemapFreshness {
  // A result worked out from files never reaches here: realResult keeps it out.
  assert(realResult(result) !== undefined, 'A worked-out result is never shown as the sitemap');
  switch (result.origin) {
    case 'served':
      return 'live';
    case 'built':
      return built === 'stale' ? 'stale' : 'current';
    case 'last-build':
    case 'preview':
      return 'earlier';
    default: {
      const exhaustive: never = result.origin;
      return exhaustive;
    }
  }
}

function nextOf(reply: GeneratedReply, input: SitemapStatusInput): SitemapNext {
  if (reply.buildable && input.hostBuilds) {
    return 'build';
  }
  if (reply.served && !reply.running && input.hostStarts) {
    return 'start-preview';
  }
  if (!input.hostBuilds) {
    return 'desktop';
  }
  return 'nothing';
}

export function sitemapStatus(input: SitemapStatusInput): SitemapStatus {
  if (input.load.kind === 'loading') {
    return { kind: 'reading' };
  }
  const reply = input.load.reply;
  const versions = versionsOf(reply);
  const [best] = versions;
  if (best === undefined) {
    const next = nextOf(reply, input);
    assert(!input.building || input.hostBuilds, 'A build runs only where the host builds');
    return { kind: 'empty', next, building: input.building };
  }
  const version = input.picked !== undefined && versions.includes(input.picked) ? input.picked : best;
  const result = version === 'result' ? realResult(reply.result) : realResult(reply.lastBuild);
  assert(result !== undefined, 'A listed version has its result');
  const freshness = freshnessOf(result, input.built);
  const canBuild = reply.buildable && input.hostBuilds && freshness !== 'live';
  const rebuild: SitemapRebuild = canBuild ? (input.building ? 'busy' : 'ready') : 'none';
  return { kind: 'shown', version, result, freshness, rebuild, versions };
}
