// Italian `settingsSource` strings (review changes and the code view in Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Codice di {file}',
  'settingsSource.readOnly': 'Sola lettura',
  'settingsSource.readOnlyHelp': 'Al momento Stacki non può salvare questo file in sicurezza, quindi è mostrato solo da leggere.',
  'settingsSource.revert': 'Scarta le modifiche',
  'settingsSource.review.added': 'Righe aggiunte',
  'settingsSource.review.creates': 'Crea {file}',
  'settingsSource.review.edits': '{file}, dalla riga {line}',
  'settingsSource.review.more': { one: '{count} riga in più', other: '{count} righe in più' },
  'settingsSource.review.removed': 'Righe rimosse',
  'settingsSource.review.same': 'Non serve cambiare nulla: il file dice già questo.',
  'settingsSource.save': 'Salva',
} as const satisfies CatalogOf<MessageKey>;
