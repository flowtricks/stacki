// German `settingsSource` strings (review changes and the code view in Settings > Site and Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Code von {file}',
  'settingsSource.readOnly': 'Schreibgeschützt',
  'settingsSource.readOnlyHelp': 'Stacki kann diese Datei im Moment nicht sicher speichern, deshalb wird sie nur zum Lesen angezeigt.',
  'settingsSource.revert': 'Änderungen verwerfen',
  'settingsSource.review.added': 'Hinzugefügte Zeilen',
  'settingsSource.review.creates': 'Erstellt {file}',
  'settingsSource.review.edits': '{file}, ab Zeile {line}',
  'settingsSource.review.more': { one: '{count} weitere Zeile', other: '{count} weitere Zeilen' },
  'settingsSource.review.removed': 'Entfernte Zeilen',
  'settingsSource.review.same': 'Nichts muss geändert werden: Die Datei sagt bereits genau das.',
  'settingsSource.save': 'Speichern',
} as const satisfies CatalogOf<MessageKey>;
