// Russian `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Закрыть',
  'configSection.cluster.bodyLimits': 'Ограничения размера запросов',
  'configSection.cluster.browserTargets': 'Целевые браузеры',
  'configSection.cluster.buildOutput': 'Результат сборки',
  'configSection.cluster.building': 'Сборка',
  'configSection.cluster.codeBlocks': 'Блоки кода',
  'configSection.cluster.dependencies': 'Зависимости',
  'configSection.cluster.devServer': 'Сервер разработки',
  'configSection.cluster.elsewhere': 'Задаётся на других экранах',
  'configSection.cluster.folders': 'Папки',
  'configSection.cluster.layoutFit': 'Макет и подгонка',
  'configSection.cluster.plugins': 'Плагины',
  'configSection.cluster.remoteImages': 'Удалённые изображения',
  'configSection.done': 'Готово',
  'configSection.inSection': 'В разделе {section}',
  'configSection.more': 'Другие параметры',
  'configSection.pending': {
    one: '{count} изменение на проверку',
    few: '{count} изменения на проверку',
    many: '{count} изменений на проверку',
    other: '{count} изменения на проверку',
  },
  'configSection.reset': 'Сбросить раздел',
  'configSection.resetHelp': 'Возвращает каждому заданному здесь параметру значение Astro по умолчанию. Вы проверяете изменение до сохранения.',
  'configSection.summary.code': '{label}: задано в коде',
  'configSection.summary.default': 'По умолчанию',
  'configSection.summary.entries': {
    one: '{label}: {count} запись',
    few: '{label}: {count} записи',
    many: '{label}: {count} записей',
    other: '{label}: {count} записи',
  },
  'configSection.summary.imageDomains': {
    one: 'Удалённые изображения с {count} сайта',
    few: 'Удалённые изображения с {count} сайтов',
    many: 'Удалённые изображения с {count} сайтов',
    other: 'Удалённые изображения с {count} сайта',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} язык',
    few: '{count} языка',
    many: '{count} языков',
    other: '{count} языка',
  },
  'configSection.summary.more': '+{count} ещё',
  'configSection.summary.off': '{label}: выключено',
  'configSection.summary.on': '{label}: включено',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Изменений больше, чем помещается в одно сохранение. Сначала нажмите «Готово» для части, затем для остальных.',
} as const satisfies CatalogOf<MessageKey>;
