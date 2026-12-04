// Russian `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Показать его шрифты',
  'fontProviders.adobe.notFound': 'В Adobe Fonts нет опубликованного веб-проекта с таким ID. Проверьте ID и опубликуйте проект на fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID веб-проекта',
  'fontProviders.adobe.projectHelp':
    'На fonts.adobe.com откройте Мои Adobe Fonts, затем Веб-проекты. ID — это короткий код рядом с вашим проектом. Это не пароль: его видно на каждой странице, где используется проект. Stacki никогда не спрашивает ваш пароль Adobe.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki не может прочитать этого провайдера, поэтому оставляет его как есть. Измените его в коде.',
  'fontProviders.draft.package': 'Выберите пакет, из которого берётся шрифт.',
  'fontProviders.draft.project': 'Введите ID вашего веб-проекта Adobe Fonts.',
  'fontProviders.freeCommercial': 'Бесплатно для коммерческого использования',
  'fontProviders.fromProvider': 'Из {provider}',
  'fontProviders.package.add': 'Добавить пакет…',
  'fontProviders.package.choose': 'Выберите пакет',
  'fontProviders.package.chooseFamily': 'Выберите шрифт',
  'fontProviders.package.family': 'Шрифт',
  'fontProviders.package.familyHelp': 'Шрифты, которые объявляет таблица стилей пакета.',
  'fontProviders.package.none': 'В этом проекте пока нет пакетов шрифтов.',
  'fontProviders.package.notInstalled': 'Есть в package.json, но ещё не установлен',
  'fontProviders.package.package': 'Пакет',
  'fontProviders.package.packageHelp': 'Пакеты шрифтов, указанные в package.json вашего проекта. При сборке сайта Astro берёт файлы шрифта из пакета.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Может не поддерживаться',
  'fontProviders.support.missing': '{name} нет в этом шрифте, поэтому настройка ни на что не влияет.',
  'fontProviders.support.remove': 'Убрать {name}',
  'fontProviders.support.unknown': 'Не удалось проверить, что поддерживает этот шрифт.',
} as const satisfies CatalogOf<MessageKey>;
