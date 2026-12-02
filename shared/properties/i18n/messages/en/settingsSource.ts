// English `settingsSource` strings: "Review changes" and the `{}` code view shared by Settings > Site and
// Settings > Redirects. The source of truth for every key beginning `settingsSource.` (docs/i18n.md).
// Alphabetical. File names and code are never translated.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'settingsSource.label': 'Code of {file}',
  'settingsSource.readOnly': 'Read only',
  'settingsSource.readOnlyHelp': 'Stacki can’t save this file safely right now, so it’s shown to read.',
  'settingsSource.revert': 'Discard changes',
  'settingsSource.review.added': 'Lines added',
  'settingsSource.review.creates': 'Creates {file}',
  'settingsSource.review.edits': '{file}, from line {line}',
  'settingsSource.review.more': { one: '{count} more line', other: '{count} more lines' },
  'settingsSource.review.removed': 'Lines removed',
  'settingsSource.review.same': 'Nothing needs to change: the file already says this.',
  'settingsSource.save': 'Save',
} as const satisfies CatalogOf<`settingsSource.${string}`>;

export type MessageKey = keyof typeof messages;
