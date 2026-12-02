// How an add-on reads on the Site screen: its brand mark (the one logo set, src/ui/brandLogos) and, for options of
// well-known add-ons, a friendly name. An option this table does not know is shown by its key, as written. Pure,
// so the table is tested alone.
// i18n-ignore-file: package names and option keys are code, spelled the same in every language.
import type { MessageKey } from '../../../lib/i18n/localeContext';
import type { BrandSlug } from '../../../ui/brandLogos/brandLogoTable';

const PACKAGE_MARKS: ReadonlyMap<string, BrandSlug> = new Map<string, BrandSlug>([
  ['@astrojs/react', 'react'],
  ['@astrojs/preact', 'preact'],
  ['@astrojs/svelte', 'svelte'],
  ['@astrojs/vue', 'vuedotjs'],
  ['@astrojs/solid-js', 'solid'],
  ['@astrojs/mdx', 'mdx'],
  ['@astrojs/tailwind', 'tailwindcss'],
  ['@tailwindcss/vite', 'tailwindcss'],
  ['@astrojs/vercel', 'vercel'],
  ['@astrojs/netlify', 'netlify'],
  ['@astrojs/cloudflare', 'cloudflare'],
  ['@astrojs/node', 'nodedotjs'],
]);

/** The add-on's mark: its own, else Astro's for an official `@astrojs/` one; undefined for the rest. */
export function integrationMark(packageName: string | undefined): BrandSlug | undefined {
  if (packageName === undefined) {
    return undefined;
  }
  return PACKAGE_MARKS.get(packageName) ?? (packageName.startsWith('@astrojs/') ? 'astro' : undefined);
}

// `package option-key` → its friendly name. Keys are Astro's own docs' option names.
const OPTION_LABELS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['@astrojs/sitemap customPages', 'siteIntegrations.option.sitemap.customPages'],
  ['@astrojs/sitemap filter', 'siteIntegrations.option.sitemap.filter'],
  ['@astrojs/sitemap changefreq', 'siteIntegrations.option.sitemap.changefreq'],
  ['@astrojs/sitemap priority', 'siteIntegrations.option.sitemap.priority'],
  ['@astrojs/sitemap lastmod', 'siteIntegrations.option.sitemap.lastmod'],
  ['@astrojs/sitemap entryLimit', 'siteIntegrations.option.sitemap.entryLimit'],
  ['@astrojs/sitemap i18n', 'siteIntegrations.option.sitemap.i18n'],
  ['@astrojs/mdx syntaxHighlight', 'siteIntegrations.option.mdx.syntaxHighlight'],
  ['@astrojs/mdx gfm', 'siteIntegrations.option.mdx.gfm'],
  ['@astrojs/mdx optimize', 'siteIntegrations.option.mdx.optimize'],
  ['@astrojs/react include', 'siteIntegrations.option.include'],
  ['@astrojs/react exclude', 'siteIntegrations.option.exclude'],
  ['@astrojs/preact compat', 'siteIntegrations.option.preact.compat'],
  ['@astrojs/tailwind applyBaseStyles', 'siteIntegrations.option.tailwind.applyBaseStyles'],
]);

/** The friendly name of an option, when the table knows it. */
export function optionLabelKey(packageName: string | undefined, path: readonly string[]): MessageKey | undefined {
  if (packageName === undefined || path.length !== 1) {
    return undefined;
  }
  return OPTION_LABELS.get(`${packageName} ${path[0] ?? ''}`);
}
