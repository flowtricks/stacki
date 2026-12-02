// English `siteIntegrations` strings (Settings > Site, the Add-ons rows): the source of truth for every key beginning
// `siteIntegrations.` (docs/i18n.md). Alphabetical. astro.config, option keys and package names are never translated.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'siteIntegrations.addItem': 'Add to {option}',
  'siteIntegrations.addItemPlaceholder': 'Add…',
  'siteIntegrations.codeHelp': 'Worked out by code, so Stacki shows it but doesn’t change it. Open it as code to edit it.',
  'siteIntegrations.done.option': 'Add-on option saved.',
  'siteIntegrations.done.remove': 'Add-on taken out of astro.config.',
  'siteIntegrations.error.code': 'This add-on is written in a way Stacki can’t change safely. Change it as code.',
  'siteIntegrations.error.undo': 'That add-on change couldn’t be undone. astro.config may have changed since.',
  'siteIntegrations.invalidNumber': '{option} takes a number.',
  'siteIntegrations.notDirect': 'This add-on is added by code (behind a condition, or in a list built by code), so it’s shown, not changed here.',
  'siteIntegrations.option.exclude': 'Files to leave out',
  'siteIntegrations.option.include': 'Files to include',
  'siteIntegrations.option.mdx.gfm': 'GitHub-style Markdown',
  'siteIntegrations.option.mdx.optimize': 'Optimize output',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Code highlighting',
  'siteIntegrations.option.preact.compat': 'React compatibility',
  'siteIntegrations.option.sitemap.changefreq': 'Change frequency',
  'siteIntegrations.option.sitemap.customPages': 'Extra pages',
  'siteIntegrations.option.sitemap.entryLimit': 'Pages per sitemap file',
  'siteIntegrations.option.sitemap.filter': 'Pages to leave out',
  'siteIntegrations.option.sitemap.i18n': 'Languages',
  'siteIntegrations.option.sitemap.lastmod': 'Last changed',
  'siteIntegrations.option.sitemap.priority': 'Priority',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Base styles',
  'siteIntegrations.options': 'Options',
  'siteIntegrations.remove': 'Remove {name}',
  'siteIntegrations.removeItem': 'Remove {item}',
  'siteIntegrations.resolvedHelp': 'The value astro.config gives it, read from the file without running it.',
  'siteIntegrations.undo.option': 'Change add-on option',
  'siteIntegrations.undo.remove': 'Remove add-on',
} as const satisfies CatalogOf<`siteIntegrations.${string}`>;

export type MessageKey = keyof typeof messages;
