// English `configSection` strings: the Config screen's index of sections, each section's dialog, the names of the
// option clusters it draws as one row and the one-line summaries of what a section sets (docs/config-options.md). The
// source of truth for every key beginning `configSection.` (docs/i18n.md). Alphabetical. Option names Astro and Vite
// use and code are never translated.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'configSection.close': 'Close',
  'configSection.done': 'Done',
  'configSection.inSection': 'In {section}',
  'configSection.more': 'More options',
  'configSection.pending': {
    one: '{count} change to review',
    other: '{count} changes to review',
  },
  'configSection.reset': 'Reset section',
  'configSection.resetHelp': 'Puts every option set here back to Astro’s default. You review the change before it’s saved.',
  'configSection.summary.code': '{label} set in code',
  'configSection.summary.default': 'Default',
  'configSection.summary.entries': {
    one: '{label}: {count} entry',
    other: '{label}: {count} entries',
  },
  'configSection.summary.imageDomains': {
    one: 'Remote images from {count} site',
    other: 'Remote images from {count} sites',
  },
  'configSection.summary.listMore': '{first} +{count}',
  'configSection.summary.locales': {
    one: '{count} language',
    other: '{count} languages',
  },
  'configSection.summary.more': '+{count} more',
  'configSection.summary.off': '{label} off',
  'configSection.summary.on': '{label} on',
  'configSection.summary.value': '{label}: {value}',
  'configSection.tooMany': 'That’s more changes than one save takes. Press Done for some first, then the rest.',
} as const satisfies CatalogOf<`configSection.${string}`>;

export type MessageKey = keyof typeof messages;
