// English `siteHosting` strings (Settings > Site, the Hosting rows): the source of truth for every key beginning
// `siteHosting.` (docs/i18n.md). Alphabetical. astro.config, getStaticPaths, package names and adapter names are
// never translated.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'siteHosting.adapter.fromHost': 'Where you publish',
  'siteHosting.adapterOther': 'This adapter isn’t one Stacki installs, so it’s kept as written. Change it as code.',
  'siteHosting.done.adapter': 'Hosting adapter set to {adapter}.',
  'siteHosting.done.adapterServer': 'Added {adapter}. Pages now build on each visit unless they say otherwise.',
  'siteHosting.done.mode': 'Hosting mode set to {mode}.',
  'siteHosting.done.noAdapter': 'Removed the hosting adapter.',
  'siteHosting.error.adapterOther': 'This site’s adapter isn’t one Stacki installs. Change it as code.',
  'siteHosting.error.changed': 'astro.config changed since this review. Choose again to see the latest.',
  'siteHosting.error.configCode': '{file} is written in a way Stacki can’t change safely. Change hosting as code.',
  'siteHosting.error.install': 'The {package} package couldn’t be installed, so nothing was changed.',
  'siteHosting.error.noConfig': 'This site has no astro.config file to change.',
  'siteHosting.error.remove': 'The {package} package couldn’t be removed, so it’s still installed. Remove it in Packages.',
  'siteHosting.error.unchanged': 'The site is already set up that way.',
  'siteHosting.error.undo': 'That hosting change couldn’t be undone. astro.config may have changed since.',
  'siteHosting.error.write': 'astro.config couldn’t be written, so it’s unchanged.',
  'siteHosting.impact.needsPaths': 'These pages need a list of their addresses (getStaticPaths) before they can be built once:',
  'siteHosting.impact.serverStays': 'These pages still build on each visit, which works only while the site has an adapter:',
  'siteHosting.impact.serverStops': 'These pages build on each visit and will stop working without an adapter:',
  'siteHosting.impact.toServer': 'These pages will build on each visit:',
  'siteHosting.impact.toStatic': 'These pages will build once:',
  'siteHosting.review.install': 'Installs the {package} package.',
  'siteHosting.review.remove': 'Also remove the {package} package',
  'siteHosting.review.removeHelp': 'Kept unless you switch this on, in case other code uses it. You can remove it later in Packages.',
  'siteHosting.review.undo': 'Undo puts astro.config back.',
  'siteHosting.review.undoInstalled': 'Undo puts astro.config back. The package stays installed.',
  'siteHosting.review.undoRemoved': 'Undo puts astro.config back, but not the removed package: add it again in Packages.',
  'siteHosting.unavailable': 'Hosting is changed in Stacki Desktop.',
  'siteHosting.undo.adapter': 'Change hosting adapter',
  'siteHosting.undo.mode': 'Change hosting mode',
} as const satisfies CatalogOf<`siteHosting.${string}`>;

export type MessageKey = keyof typeof messages;
