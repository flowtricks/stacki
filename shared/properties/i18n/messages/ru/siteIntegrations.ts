// Russian `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Добавить в {option}',
  'siteIntegrations.addItemPlaceholder': 'Добавить…',
  'siteIntegrations.codeHelp': 'Вычисляется кодом, поэтому Stacki показывает это, но не меняет. Откройте как код, чтобы изменить.',
  'siteIntegrations.done.option': 'Параметр дополнения сохранён.',
  'siteIntegrations.done.remove': 'Дополнение убрано из astro.config.',
  'siteIntegrations.error.code': 'Это дополнение записано так, что Stacki не может безопасно его изменить. Измените как код.',
  'siteIntegrations.error.undo': 'Не удалось отменить это изменение дополнения. Возможно, astro.config с тех пор изменился.',
  'siteIntegrations.invalidNumber': '{option} принимает число.',
  'siteIntegrations.notDirect':
    'Это дополнение добавляется кодом (за условием или в списке, созданном кодом), поэтому здесь оно только показано и не меняется.',
  'siteIntegrations.option.exclude': 'Файлы, которые исключить',
  'siteIntegrations.option.include': 'Файлы, которые включить',
  'siteIntegrations.option.mdx.gfm': 'Markdown в стиле GitHub',
  'siteIntegrations.option.mdx.optimize': 'Оптимизировать вывод',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Подсветка кода',
  'siteIntegrations.option.preact.compat': 'Совместимость с React',
  'siteIntegrations.option.sitemap.changefreq': 'Частота изменения',
  'siteIntegrations.option.sitemap.customPages': 'Дополнительные страницы',
  'siteIntegrations.option.sitemap.entryLimit': 'Страниц в одном файле карты сайта',
  'siteIntegrations.option.sitemap.filter': 'Страницы, которые исключить',
  'siteIntegrations.option.sitemap.i18n': 'Языки',
  'siteIntegrations.option.sitemap.lastmod': 'Последнее изменение',
  'siteIntegrations.option.sitemap.priority': 'Приоритет',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Базовые стили',
  'siteIntegrations.options': 'Параметры',
  'siteIntegrations.remove': 'Убрать {name}',
  'siteIntegrations.removeItem': 'Убрать {item}',
  'siteIntegrations.resolvedHelp': 'Значение, которое задаёт astro.config, прочитанное из файла без его запуска.',
  'siteIntegrations.undo.option': 'Изменить параметр дополнения',
  'siteIntegrations.undo.remove': 'Убрать дополнение',
} as const satisfies CatalogOf<MessageKey>;
