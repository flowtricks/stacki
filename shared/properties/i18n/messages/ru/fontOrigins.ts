// Russian `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Показать его шрифты',
  'fontOrigins.adobe.notFound': 'В Adobe Fonts нет опубликованного веб-проекта с таким ID. Проверьте ID и опубликуйте проект на fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID веб-проекта',
  'fontOrigins.adobe.projectHelp':
    'На fonts.adobe.com откройте Мои Adobe Fonts, затем Веб-проекты. ID — это короткий код рядом с вашим проектом. Это не пароль: его видно на каждой странице, где используется проект. Stacki никогда не спрашивает ваш пароль Adobe.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki не может прочитать этого провайдера, поэтому оставляет его как есть. Измените его в коде.',
  'fontOrigins.draft.package': 'Выберите пакет, из которого берётся шрифт.',
  'fontOrigins.draft.project': 'Введите ID вашего веб-проекта Adobe Fonts.',
  'fontOrigins.freeCommercial': 'Бесплатно для коммерческого использования',
  'fontOrigins.fromProvider': 'Из {provider}',
  'fontOrigins.package.add': 'Добавить пакет…',
  'fontOrigins.package.choose': 'Выберите пакет',
  'fontOrigins.package.chooseFamily': 'Выберите шрифт',
  'fontOrigins.package.family': 'Шрифт',
  'fontOrigins.package.familyHelp': 'Шрифты, которые объявляет таблица стилей пакета.',
  'fontOrigins.package.none': 'В этом проекте пока нет пакетов шрифтов.',
  'fontOrigins.package.notInstalled': 'Есть в package.json, но ещё не установлен',
  'fontOrigins.package.package': 'Пакет',
  'fontOrigins.package.packageHelp': 'Пакеты шрифтов, указанные в package.json вашего проекта. При сборке сайта Astro берёт файлы шрифта из пакета.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Может не поддерживаться',
  'fontOrigins.support.missing': '{name} нет в этом шрифте, поэтому настройка ни на что не влияет.',
  'fontOrigins.support.remove': 'Убрать {name}',
  'fontOrigins.support.unknown': 'Не удалось проверить, что поддерживает этот шрифт.',
} as const satisfies CatalogOf<MessageKey>;
