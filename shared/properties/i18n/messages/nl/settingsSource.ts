// Dutch `settingsSource` strings (review changes and the code view in Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Code van {file}',
  'settingsSource.readOnly': 'Alleen lezen',
  'settingsSource.readOnlyHelp': 'Stacki kan dit bestand nu niet veilig opslaan, dus het wordt alleen ter inzage getoond.',
  'settingsSource.revert': 'Wijzigingen verwerpen',
  'settingsSource.review.added': 'Toegevoegde regels',
  'settingsSource.review.creates': 'Maakt {file} aan',
  'settingsSource.review.edits': '{file}, vanaf regel {line}',
  'settingsSource.review.more': { one: '{count} regel meer', other: '{count} regels meer' },
  'settingsSource.review.removed': 'Verwijderde regels',
  'settingsSource.review.same': 'Er hoeft niets te veranderen: het bestand zegt dit al.',
  'settingsSource.save': 'Opslaan',
} as const satisfies CatalogOf<MessageKey>;
