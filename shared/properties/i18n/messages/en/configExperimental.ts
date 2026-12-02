// English `configExperimental` strings: the Config screen's words for Astro's experimental flags and legacy
// switches (shared/properties/configOptions/curatedExperimental.ts). Alphabetical.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools workspace',
  'configExperimental.chromeDevtoolsHelp': 'Lets Chrome’s developer tools save edits straight to your project files while previewing.',
  'configExperimental.clientPrerender': 'Prerender linked pages',
  'configExperimental.clientPrerenderHelp': 'Supported browsers fully load prefetched pages ahead of time, so they open instantly. Works with Prefetch.',
  'configExperimental.collectionStorage': 'Content store files',
  'configExperimental.collectionStorage.chunked': 'Split into parts',
  'configExperimental.collectionStorage.single': 'One file',
  'configExperimental.collectionStorageHelp': 'Splits a very large content store into smaller files, for hosts that limit file size.',
  'configExperimental.contentIntellisense': 'Content editor hints',
  'configExperimental.contentIntellisenseHelp': 'Code editors suggest fields while you write content files like Markdown.',
  'configExperimental.incrementalBuild': 'Incremental builds',
  'configExperimental.incrementalBuildHelp': 'Skips pages whose data and code haven’t changed since the last build.',
  'configExperimental.legacyCollections': 'Older content collections',
  'configExperimental.legacyCollectionsHelp': 'Keeps content collections written for Astro 4 working while you move them over.',
  'configExperimental.parallelPrerender': 'Build on several cores',
  'configExperimental.parallelPrerenderHelp': 'Builds pages on several CPU cores at once. Faster for large sites, but uses more memory.',
  'configExperimental.redirectPage': 'Custom redirect page',
  'configExperimental.redirectPageHelp': 'Uses your own src/pages/3xx.astro for the pages that redirects make.',
  'configExperimental.svgOptimizer': 'SVG optimizer',
  'configExperimental.svgOptimizerHelp': 'Makes SVG files smaller when the site is built. Written as code.',
} as const satisfies CatalogOf<`configExperimental.${string}`>;

export type MessageKey = keyof typeof messages;
