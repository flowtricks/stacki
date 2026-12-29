// Where this site is published, as far as Redirects needs to know: whether its host reads a `_redirects` file
// (Cloudflare Pages and Workers, Netlify), and which hosting adapter astro.config names. Cloudflare is found the
// way the robots.txt editor finds it (its adapter package, a Wrangler file or cloudflare.config.ts) and from the site's own
// publishing settings and destinations; a settings file that cannot be read is treated as saying nothing.
import { CLOUDFLARE_CONFIG, WRANGLER_FILES } from '../cloudflare/siteVersion';
import { readPublishConfig } from '../publishConfig';
import { readPublishDestinations } from '../publishDestination';
import { readProjectFile } from '../seo/seoFiles';
import type { SiteModel } from '../seo/siteModel';
import type { RedirectAdapter } from '../../../shared/properties/redirects/redirectsContract';

export type FileHost = 'cloudflare' | 'netlify';

function publishedTo(root: string): ReadonlySet<string> {
  const providers = new Set<string>();
  try {
    providers.add(readPublishConfig(root).hosting.provider);
  } catch {
    // No publishing settings, or ones this version cannot read: they say nothing about the host.
  }
  try {
    for (const destination of readPublishDestinations(root).destinations) {
      if (destination.target.kind === 'host') {
        providers.add(destination.target.hosting.provider);
      }
    }
  } catch {
    // The same for destinations.
  }
  return providers;
}

function present(root: string, file: string): boolean {
  return readProjectFile(root, file).kind !== 'missing';
}

/** The host that serves `_redirects` for this site, when there is one. */
export function fileHostOf(model: Pick<SiteModel, 'root' | 'dependencies'>): FileHost | undefined {
  const providers = publishedTo(model.root);
  const wrangler = [...WRANGLER_FILES, CLOUDFLARE_CONFIG].some((file) => present(model.root, file));
  if (providers.has('cloudflare') || providers.has('cloudflare-workers') || wrangler || model.dependencies.has('@astrojs/cloudflare')) {
    return 'cloudflare';
  }
  if (providers.has('netlify')) {
    return 'netlify';
  }
  return undefined;
}

const ADAPTERS: Readonly<Record<string, RedirectAdapter>> = {
  '@astrojs/cloudflare': 'cloudflare',
  '@astrojs/netlify': 'netlify',
  '@astrojs/vercel': 'vercel',
  '@astrojs/vercel/serverless': 'vercel',
  '@astrojs/vercel/static': 'vercel',
};

/** The adapter astro.config names, by its package. */
export function adapterKind(adapter: string | undefined): RedirectAdapter {
  if (adapter === undefined) {
    return 'none';
  }
  return ADAPTERS[adapter] ?? 'other';
}
