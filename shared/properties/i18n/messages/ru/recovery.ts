// Russian `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Холст',
  'recovery.pane.codeView': 'Представление кода',
  'recovery.pane.leftPanel': 'Эта панель',
  'recovery.pane.rightPanel': 'Эта панель',
  'recovery.reason.loadFailed': 'Не удалось загрузить окно приложения ({description}, код {code}).',
  'recovery.reason.loopGuard': 'Окно перезагружалось {count} раз подряд и каждый раз давало сбой, поэтому Stacki прекратил попытки.',
  'recovery.reason.renderError': 'Интерфейс аварийно завершился при отрисовке: {message}',
  'recovery.reason.rendererGone': 'Окно приложения неожиданно остановилось ({reason}).',
  'recovery.screen.copied': 'Скопировано',
  'recovery.screen.copyDetails': 'Копировать подробности',
  'recovery.screen.filesSafe': 'Файлы вашего проекта на диске не изменились.',
  'recovery.screen.openProject': 'Открыть другой проект',
  'recovery.screen.reload': 'Перезагрузить',
  'recovery.screen.title': 'Stacki нужно восстановиться',
} as const satisfies CatalogOf<MessageKey>;
