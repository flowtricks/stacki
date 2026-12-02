// Russian `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID записи',
  'cmsFeed.idFrom.link': 'Ссылка на запись',
  'cmsFeed.idFrom.title': 'Заголовок записи',
  'cmsFeed.menu.open': 'Открыть ленту в браузере',
  'cmsFeed.menu.replace': 'Заменить ссылку…',
  'cmsFeed.notFeedSource': '{collection} — не источник-лента.',
  'cmsFeed.pageWithoutFeed': 'Эта страница не указывает ленту. Вставьте адрес самой ленты.',
  'cmsFeed.problem.badCharacter': 'В этой ленте есть символ, недопустимый для ленты (строка {line}, столбец {column}).',
  'cmsFeed.problem.declarations': 'Эта лента объявляет собственные сущности, которые Stacki не читает из соображений безопасности.',
  'cmsFeed.problem.malformed': 'В разметке этой ленты есть ошибка (строка {line}, столбец {column}).',
  'cmsFeed.problem.notFeed': 'Эта ссылка открывает файл, но не ленту RSS или Atom.',
  'cmsFeed.problem.notUtf8': 'Эта лента — некорректный текст в UTF-8.',
  'cmsFeed.problem.otherEncoding': 'Эта лента сохранена не в UTF-8. Попросите владельца опубликовать её в UTF-8.',
  'cmsFeed.problem.tooBig': 'Эта лента устроена так, что она слишком велика для безопасного чтения (строка {line}, столбец {column}).',
  'cmsFeed.problem.tooLarge': 'Эта лента больше 5 MB.',
  'cmsFeed.problem.tooManyItems': 'В этой ленте больше 1000 записей.',
  'cmsFeed.refresh.done': {
    one: 'Лента обновлена: {count} запись.',
    few: 'Лента обновлена: {count} записи.',
    many: 'Лента обновлена: {count} записей.',
    other: 'Лента обновлена: {count} записи.',
  },
  'cmsFeed.remove.tip': 'Сохранённая копия записей тоже удалится. Отмена вернёт всё обратно.',
  'cmsFeed.replace.action': 'Заменить',
  'cmsFeed.replace.title': 'Заменить ссылку на ленту',
  'cmsFeed.step.address': 'Адрес ленты или сайта',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Лента',
  'cmsFeed.step.chooseTip': 'Лент на этом сайте: {count}. Выберите одну.',
  'cmsFeed.step.find': 'Найти ленту',
  'cmsFeed.step.idFrom': 'Адреса страниц берутся из',
  'cmsFeed.step.itemsMax': 'Сколько записей хранить',
  'cmsFeed.step.itemsMaxTip': 'Самые новые записи, не больше 200.',
  'cmsFeed.step.plainTextTip': 'Записи хранятся как обычный текст: без форматирования.',
  'cmsFeed.step.postCount': {
    one: '{count} запись',
    few: '{count} записи',
    many: '{count} записей',
    other: '{count} записи',
  },
  'cmsFeed.step.preview': 'Первые записи ленты {title}',
  'cmsFeed.step.snapshot': 'Сохранить копию в сайте',
  'cmsFeed.step.snapshotTip': 'Если лента недоступна при сборке сайта, будет использована эта сохранённая копия.',
  'cmsFeed.step.suggested': 'Рекомендуем',
  'cmsFeed.undo.replace': 'Заменить ссылку на ленту',
} as const satisfies CatalogOf<MessageKey>;
