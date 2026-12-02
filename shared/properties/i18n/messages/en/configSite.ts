// English `configSite` strings: the Config screen's words for the "Site and URLs" and "Build and output" options
// (shared/properties/configOptions/curatedSite.ts). Alphabetical. Option names, paths and code are not translated.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'configSite.adapterHelp': 'The package that runs your site on its host. It’s set up when you publish.',
  'configSite.buildAssets': 'Asset folder name',
  'configSite.buildAssetsHelp': 'The folder built styles and scripts go in, like _astro. Change it only if your host needs another name.',
  'configSite.buildConcurrency': 'Pages built at once',
  'configSite.buildConcurrencyHelp': 'How many pages are built side by side. Leave it at 1 unless builds are slow and your computer has memory to spare.',
  'configSite.buildRedirects': 'Build redirect pages',
  'configSite.buildRedirectsHelp': 'Makes a small page for each redirect when the site is built. Turn it off if your host answers redirects itself.',
  'configSite.cacheDir': 'Cache folder',
  'configSite.cacheDirHelp': 'Where Astro keeps files between builds so the next one is faster.',
  'configSite.compressHtml': 'Compress HTML',
  'configSite.compressHtml.jsx': 'Keep spaces between words',
  'configSite.compressHtmlHelp': 'Removes extra spaces from your pages’ HTML so they load a little faster.',
  'configSite.integrationsHelp': 'Add-ons that extend Astro, like the sitemap or React.',
  'configSite.outDir': 'Build folder',
  'configSite.outDirHelp': 'Where the built site is saved, like ./dist. This is what gets published.',
  'configSite.outputHelp': 'Whether pages are built ahead of time or made when visited. It’s set by how the site is published.',
  'configSite.prerenderConflict': 'When two pages share an address',
  'configSite.prerenderConflict.error': 'Stop the build',
  'configSite.prerenderConflict.ignore': 'Ignore it',
  'configSite.prerenderConflict.warn': 'Warn and go on',
  'configSite.prerenderConflictHelp': 'What happens when a built page and a page made on request have the same address.',
  'configSite.publicDir': 'Public folder',
  'configSite.publicDirHelp': 'Files here are copied to the site as they are, like favicon.ico or robots.txt.',
  'configSite.redirectsHelp': 'Addresses that send visitors on to other pages.',
  'configSite.root': 'Project folder',
  'configSite.rootHelp': 'The folder Astro treats as the project. Stacki opens the project from its own folder.',
  'configSite.scopedStyleStrategy': 'Component style method',
  'configSite.scopedStyleStrategy.attribute': 'Data attributes',
  'configSite.scopedStyleStrategy.class': 'Class names',
  'configSite.scopedStyleStrategy.where': 'Low-priority selectors',
  'configSite.scopedStyleStrategyHelp': 'How Astro keeps a component’s styles to that component. Change it only if styles override each other unexpectedly.',
  'configSite.srcDir': 'Source folder',
  'configSite.srcDirHelp': 'Where your pages, components and layouts live, like ./src.',
} as const satisfies CatalogOf<`configSite.${string}`>;

export type MessageKey = keyof typeof messages;
