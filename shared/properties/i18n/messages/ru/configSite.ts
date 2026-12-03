// Russian `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.buildAssets': 'Имя папки ресурсов',
  'configSite.buildAssetsHelp': 'Папка, куда попадают собранные стили и скрипты, например _astro. Меняйте, только если хостингу нужно другое имя.',
  'configSite.buildConcurrency': 'Страниц собирается одновременно',
  'configSite.buildConcurrencyHelp': 'Сколько страниц собирается параллельно. Оставьте 1, если сборка не медленная и на компьютере нет запаса памяти.',
  'configSite.buildRedirects': 'Собирать страницы редиректов',
  'configSite.buildRedirectsHelp': 'Создаёт небольшую страницу для каждого редиректа при сборке сайта. Отключите, если ваш хостинг сам обрабатывает редиректы.',
  'configSite.cacheDir': 'Папка кэша',
  'configSite.cacheDirHelp': 'Где Astro хранит файлы между сборками, чтобы следующая была быстрее.',
  'configSite.compressHtml': 'Сжимать HTML',
  'configSite.compressHtml.jsx': 'Сохранять пробелы между словами',
  'configSite.compressHtmlHelp': 'Убирает лишние пробелы из HTML ваших страниц, чтобы они загружались чуть быстрее.',
  'configSite.integrationsHelp': 'Дополнения, расширяющие Astro, например карта сайта или React.',
  'configSite.outDir': 'Папка сборки',
  'configSite.outDirHelp': 'Где сохраняется собранный сайт, например ./dist. Именно это публикуется.',
  'configSite.prerenderConflict': 'Если у двух страниц один адрес',
  'configSite.prerenderConflict.error': 'Остановить сборку',
  'configSite.prerenderConflict.ignore': 'Игнорировать',
  'configSite.prerenderConflict.warn': 'Предупредить и продолжить',
  'configSite.prerenderConflictHelp': 'Что происходит, когда у собранной страницы и страницы, создаваемой по запросу, один и тот же адрес.',
  'configSite.publicDir': 'Публичная папка',
  'configSite.publicDirHelp': 'Файлы отсюда копируются на сайт как есть, например favicon.ico или robots.txt.',
  'configSite.redirectsHelp': 'Адреса, которые отправляют посетителей на другие страницы.',
  'configSite.root': 'Папка проекта',
  'configSite.rootHelp': 'Папка, которую Astro считает проектом. Stacki открывает проект из его собственной папки.',
  'configSite.scopedStyleStrategy': 'Способ стилей компонентов',
  'configSite.scopedStyleStrategy.attribute': 'Атрибуты data',
  'configSite.scopedStyleStrategy.class': 'Имена классов',
  'configSite.scopedStyleStrategy.where': 'Селекторы с низким приоритетом',
  'configSite.scopedStyleStrategyHelp':
    'Как Astro ограничивает стили компонента этим компонентом. Меняйте, только если стили неожиданно перекрывают друг друга.',
  'configSite.srcDir': 'Папка исходников',
  'configSite.srcDirHelp': 'Где лежат ваши страницы, компоненты и макеты, например ./src.',
} as const satisfies CatalogOf<MessageKey>;
