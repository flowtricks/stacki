// Russian `settingsSource` strings (the code view shared by Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Код {file}',
  'settingsSource.readOnly': 'Только чтение',
  'settingsSource.readOnlyHelp': 'Stacki сейчас не может безопасно сохранить этот файл, поэтому он показан только для чтения.',
  'settingsSource.revert': 'Отменить изменения',
  'settingsSource.review.added': 'Добавленные строки',
  'settingsSource.review.creates': 'Создаёт {file}',
  'settingsSource.review.edits': '{file}, начиная со строки {line}',
  'settingsSource.review.more': { one: 'ещё {count} строка', few: 'ещё {count} строки', many: 'ещё {count} строк', other: 'ещё {count} строк' },
  'settingsSource.review.removed': 'Удалённые строки',
  'settingsSource.review.same': 'Ничего менять не нужно: в файле уже так написано.',
  'settingsSource.save': 'Сохранить',
} as const satisfies CatalogOf<MessageKey>;
