// Russian `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'Не удалось прочитать {collection}: {detail}',
  'cmsSources.backend.readOnly': '{collection} здесь доступна только для чтения.',
  'cmsSources.kind.codeLoader': 'Создаётся кодом',
  'cmsSources.kind.connectedCms': 'Подключённая CMS',
  'cmsSources.kind.contentCollection': 'Коллекция',
  'cmsSources.kind.csvFile': 'Файл таблицы (CSV)',
  'cmsSources.kind.dataFile': 'Файл данных',
  'cmsSources.kind.restApi': 'API (ссылка на JSON)',
  'cmsSources.kind.rssFeed': 'Лента блога или новостей (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet или ссылка на CSV',
  'cmsSources.readOnly.builtByCode': 'Эти строки создаёт код сайта, поэтому изменить их здесь нельзя.',
  'cmsSources.readOnly.differsFromBuild':
    'Ваш сайт читает этот файл не так, как Stacki, поэтому редактирование отключено, чтобы сохранить все строки в целости.',
  'cmsSources.readOnly.label': 'Только чтение',
  'cmsSources.readOnly.parserFailed': 'Не удалось прочитать этот файл: {detail}',
  'cmsSources.readOnly.refused': 'Эта коллекция доступна только для чтения.',
  'cmsSources.readOnly.webSource': 'Эти строки берутся из интернета. Меняйте их там, где они хранятся.',
  'cmsSources.refresh.action': 'Обновить',
  'cmsSources.refresh.done': 'Всё актуально.',
  'cmsSources.refresh.failed': 'Не удалось обновить. Показаны последние строки.',
  'cmsSources.refresh.local': 'Эти строки хранятся в файлах вашего сайта.',
  'cmsSources.refresh.never': 'Ещё не загружено',
  'cmsSources.refresh.nothing': 'Обновлять нечего. Эти строки хранятся в файлах вашего сайта.',
  'cmsSources.refresh.running': 'Обновление…',
  'cmsSources.refresh.stale': 'Не удалось обновить. Показаны данные от {time}.',
  'cmsSources.refresh.updated': 'Обновлено {time}',
  'cmsSources.skipped': {
    one: '{count} строка без id или slug, либо с повторяющимся, поэтому ваш сайт её пропускает.',
    few: '{count} строки без id или slug, либо с повторяющимися, поэтому ваш сайт их пропускает.',
    many: '{count} строк без id или slug, либо с повторяющимися, поэтому ваш сайт их пропускает.',
    other: '{count} строки без id или slug, либо с повторяющимися, поэтому ваш сайт их пропускает.',
  },
  'cmsSources.support.astroMissing': 'Сначала установите пакеты этого сайта.',
  'cmsSources.support.needsAstro5': 'Нужен Astro 5 или новее.',
} as const satisfies CatalogOf<MessageKey>;
