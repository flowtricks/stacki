// Polish `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'Nie udało się odczytać: {collection}. {detail}',
  'cmsSources.backend.readOnly': '{collection} jest tutaj tylko do odczytu.',
  'cmsSources.kind.codeLoader': 'Tworzone przez kod',
  'cmsSources.kind.connectedCms': 'Połączony CMS',
  'cmsSources.kind.contentCollection': 'Kolekcja',
  'cmsSources.kind.csvFile': 'Plik arkusza (CSV)',
  'cmsSources.kind.dataFile': 'Plik z danymi',
  'cmsSources.kind.restApi': 'API (link JSON)',
  'cmsSources.kind.rssFeed': 'Kanał bloga lub wiadomości (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet lub link CSV',
  'cmsSources.readOnly.builtByCode': 'Te wiersze tworzy kod w tej stronie, więc nie można ich tutaj zmieniać.',
  'cmsSources.readOnly.differsFromBuild': 'Twoja strona odczytuje ten plik inaczej niż Stacki, więc edycja jest wyłączona, aby każdy wiersz był bezpieczny.',
  'cmsSources.readOnly.label': 'Tylko do odczytu',
  'cmsSources.readOnly.parserFailed': 'Nie udało się odczytać tego pliku: {detail}',
  'cmsSources.readOnly.refused': 'Ta kolekcja jest tylko do odczytu.',
  'cmsSources.readOnly.webSource': 'Te wiersze pochodzą z internetu. Zmień je tam, gdzie się znajdują.',
  'cmsSources.refresh.action': 'Odśwież',
  'cmsSources.refresh.done': 'Wszystko aktualne.',
  'cmsSources.refresh.failed': 'Nie udało się zaktualizować. Widać ostatnie wiersze.',
  'cmsSources.refresh.local': 'Te wiersze są w plikach Twojej strony.',
  'cmsSources.refresh.never': 'Jeszcze nie pobrano',
  'cmsSources.refresh.nothing': 'Nie ma czego odświeżać. Te wiersze są w plikach Twojej strony.',
  'cmsSources.refresh.running': 'Odświeżanie…',
  'cmsSources.refresh.stale': 'Nie udało się zaktualizować. Widać dane z {time}.',
  'cmsSources.refresh.updated': 'Zaktualizowano {time}',
  'cmsSources.skipped': {
    one: '{count} wiersz nie ma id ani slug albo je powtarza, więc Twoja strona go pomija.',
    few: '{count} wiersze nie mają id ani slug albo je powtarzają, więc Twoja strona je pomija.',
    many: '{count} wierszy nie ma id ani slug albo je powtarza, więc Twoja strona je pomija.',
    other: '{count} wiersza nie ma id ani slug albo je powtarza, więc Twoja strona je pomija.',
  },
  'cmsSources.support.astroMissing': 'Najpierw zainstaluj pakiety tej strony.',
  'cmsSources.support.needsAstro5': 'Wymaga Astro 5 lub nowszego.',
} as const satisfies CatalogOf<MessageKey>;
