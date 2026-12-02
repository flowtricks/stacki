// Polish `settingsSource` strings (review changes and the code view in Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Kod pliku {file}',
  'settingsSource.readOnly': 'Tylko do odczytu',
  'settingsSource.readOnlyHelp': 'Stacki nie może teraz bezpiecznie zapisać tego pliku, więc jest pokazany tylko do przeczytania.',
  'settingsSource.revert': 'Odrzuć zmiany',
  'settingsSource.review.added': 'Dodane wiersze',
  'settingsSource.review.creates': 'Tworzy {file}',
  'settingsSource.review.edits': '{file}, od wiersza {line}',
  'settingsSource.review.more': {
    one: '{count} wiersz więcej',
    few: '{count} wiersze więcej',
    many: '{count} wierszy więcej',
    other: '{count} wiersza więcej',
  },
  'settingsSource.review.removed': 'Usunięte wiersze',
  'settingsSource.review.same': 'Nic nie trzeba zmieniać: plik już tak wygląda.',
  'settingsSource.save': 'Zapisz',
} as const satisfies CatalogOf<MessageKey>;
