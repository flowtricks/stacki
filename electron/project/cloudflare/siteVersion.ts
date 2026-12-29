// Which of Cloudflare's two ways a site is set up and published, chosen from the @astrojs/cloudflare installed in it and
// never from a setting of Stacki's, so sites on either way sit side by side:
//
// - `wrangler`, adapters up to 14 and every site without the adapter: settings in a Wrangler file, deployed by Wrangler;
// - `cf`, adapters from 15 on: settings in cloudflare.config.ts, a build that writes `.cloudflare/output`, deployed by
//   Cloudflare's `cf`. A newer major than Stacki has been tested with counts as this one too.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { toRecord } from '../../../shared/core/record';
import { parseVersion } from '../../../shared/properties/packages/semver';
import { untestedAgainst } from '../../../shared/properties/packages/testedVersions';
import { installedPackageVersion } from '../../lib/installFolders';

export const CLOUDFLARE_ADAPTER = '@astrojs/cloudflare';
/** The settings file of an adapter from 15 on. */
export const CLOUDFLARE_CONFIG = 'cloudflare.config.ts';
/** The settings files Wrangler reads, in the order it looks for them. */
export const WRANGLER_FILES = ['wrangler.json', 'wrangler.jsonc', 'wrangler.toml'] as const;

/** Where a build of an adapter from 15 on puts the pages and files it made, whatever `outDir` says. */
const CLOUDFLARE_ASSETS = '.cloudflare/output/v1/workers/default/assets';

const CF_MAJOR_MIN = 15;

export type CloudflareWay = 'wrangler' | 'cf';

export function wayOfAdapter(version: string | undefined): CloudflareWay {
  const major = version === undefined ? undefined : parseVersion(version)?.major;
  return major !== undefined && major >= CF_MAJOR_MIN ? 'cf' : 'wrangler';
}

export function cloudflareWay(root: string): CloudflareWay {
  return wayOfAdapter(adapterVersion(root));
}

/**
 * The adapter's version: the installed copy's, whatever package.json allows, since that is the one that builds. Before
 * the site is installed, the lowest version package.json names; a range that lives elsewhere (`catalog:`) names none.
 */
export function adapterVersion(root: string): string | undefined {
  const installed = installedPackageVersion(root, CLOUDFLARE_ADAPTER);
  if (installed !== undefined) {
    return installed;
  }
  let manifest: Readonly<Record<string, unknown>> | undefined;
  try {
    const input: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    manifest = toRecord(input);
  } catch {
    // Whoever needs package.json itself says what is wrong with it.
    return undefined;
  }
  const range = [manifest?.['dependencies'], manifest?.['devDependencies']].map((list) => toRecord(list)?.[CLOUDFLARE_ADAPTER]).find(Boolean);
  const numbers = typeof range === 'string' ? (/^[~^>=v\s]*(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(range) ?? []).slice(1, 4) : [];
  return numbers[0] === undefined ? undefined : numbers.map((part) => part ?? '0').join('.');
}

/** The first Wrangler file in the site's folder, by name. */
export function wranglerFileOf(root: string): string | undefined {
  return WRANGLER_FILES.find((name) => existsSync(path.join(root, name)));
}

/**
 * The Wrangler file of a site whose adapter no longer reads it and has nothing else to read: such a site cannot build
 * until cloudflare.config.ts exists. Undefined for every other site.
 */
export function unmovedWranglerFile(root: string, version: string | undefined = adapterVersion(root)): string | undefined {
  if (wayOfAdapter(version) === 'wrangler' || existsSync(path.join(root, CLOUDFLARE_CONFIG))) {
    return undefined;
  }
  return wranglerFileOf(root);
}

/** The folder, forward slashes, that holds the site's built files when `outputDirectory` is Astro's own answer. */
export function builtDirectory(root: string, outputDirectory: string): string {
  if (cloudflareWay(root) === 'cf' && existsSync(path.join(root, CLOUDFLARE_ASSETS))) {
    return CLOUDFLARE_ASSETS;
  }
  // Every other site, and one that has the adapter without using it. A `dist` beside the newer folder is from before the
  // site moved, so it is only read when there is nothing newer.
  return outputDirectory;
}

/** The adapter and its version when it is a newer major than Stacki has been tested with. */
export function untestedAdapter(root: string): { readonly name: string; readonly version: string } | undefined {
  const version = installedPackageVersion(root, CLOUDFLARE_ADAPTER);
  return version !== undefined && untestedAgainst(CLOUDFLARE_ADAPTER, version) !== undefined ? { name: CLOUDFLARE_ADAPTER, version } : undefined;
}
