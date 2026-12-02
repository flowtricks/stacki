// Russian `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Рабочая область Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp': 'Позволяет инструментам разработчика Chrome сохранять правки прямо в файлы проекта во время предпросмотра.',
  'configExperimental.clientPrerender': 'Предварительно отрисовывать страницы по ссылкам',
  'configExperimental.clientPrerenderHelp':
    'Поддерживаемые браузеры полностью загружают предзагруженные страницы заранее, и они открываются мгновенно. Работает с предзагрузкой.',
  'configExperimental.collectionStorage': 'Файлы хранилища содержимого',
  'configExperimental.collectionStorage.chunked': 'Разбито на части',
  'configExperimental.collectionStorage.single': 'Один файл',
  'configExperimental.collectionStorageHelp': 'Делит очень большое хранилище содержимого на файлы поменьше, для хостингов с ограничением размера файла.',
  'configExperimental.contentIntellisense': 'Подсказки в редакторе содержимого',
  'configExperimental.contentIntellisenseHelp': 'Редакторы кода подсказывают поля, пока вы пишете файлы содержимого вроде Markdown.',
  'configExperimental.incrementalBuild': 'Инкрементальная сборка',
  'configExperimental.incrementalBuildHelp': 'Пропускает страницы, данные и код которых не менялись с прошлой сборки.',
  'configExperimental.legacyCollections': 'Прежние коллекции содержимого',
  'configExperimental.legacyCollectionsHelp': 'Сохраняет работоспособность коллекций содержимого, написанных для Astro 4, пока вы их переносите.',
  'configExperimental.parallelPrerender': 'Сборка на нескольких ядрах',
  'configExperimental.parallelPrerenderHelp':
    'Собирает страницы одновременно на нескольких ядрах процессора. Быстрее для больших сайтов, но требует больше памяти.',
  'configExperimental.redirectPage': 'Своя страница редиректа',
  'configExperimental.redirectPageHelp': 'Использует ваш src/pages/3xx.astro для страниц, которые создают редиректы.',
  'configExperimental.svgOptimizer': 'Оптимизатор SVG',
  'configExperimental.svgOptimizerHelp': 'Уменьшает файлы SVG при сборке сайта. Записывается кодом.',
} as const satisfies CatalogOf<MessageKey>;
