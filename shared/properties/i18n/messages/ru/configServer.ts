// Russian `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Самый большой запрос формы или действия',
  'configServer.actionBodySizeHelp':
    'Наибольший объём данных, в байтах, который форма или действие могут отправить странице, создаваемой по запросу. По умолчанию 1 MB.',
  'configServer.allowedDomains': 'Разрешённые хосты пересылки',
  'configServer.allowedDomainsHelp': 'Хосты, которые прокси перед вашим сайтом может указывать при пересылке запросов. Записываются кодом.',
  'configServer.allowedHosts': 'Разрешённые адреса предпросмотра',
  'configServer.allowedHostsHelp':
    'Другие имена, по которым можно открыть предпросмотр, например mysite.test. Нужны, когда туннель или прокси пересылает запросы на него.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'Добавляет политику, которая сообщает браузерам, какие скрипты и стили можно запускать. Подробные политики записываются кодом.',
  'configServer.envSchemaHelp': 'Переменные окружения, которых ждёт ваш сайт, по именам. Их типы и значения остаются в коде и файлах .env.',
  'configServer.headers': 'Заголовки предпросмотра',
  'configServer.headersHelp': 'Дополнительные HTTP-заголовки, которые предпросмотр отправляет с каждой страницей. Записываются кодом.',
  'configServer.islandBodySize': 'Самый большой запрос серверного острова',
  'configServer.islandBodySizeHelp': 'Наибольший объём данных, в байтах, который серверный остров может отправить в ответ. По умолчанию 1 MB.',
  'configServer.open': 'Открывать вкладку браузера',
  'configServer.openHelp': 'Открывает браузер при запуске собственного сервера Astro. Предпросмотру Stacki это не нужно.',
  'configServer.toolbarPlacement': 'Положение панели инструментов',
  'configServer.toolbarPlacement.center': 'Внизу по центру',
  'configServer.toolbarPlacement.left': 'Внизу слева',
  'configServer.toolbarPlacement.right': 'Внизу справа',
  'configServer.toolbarPlacementHelp': 'Где в предпросмотре находится панель инструментов Astro.',
  'configServer.validateSecrets': 'Проверять секреты при запуске',
  'configServer.validateSecretsHelp': 'Проверяет, что секретные переменные есть при запуске сайта, а не только тогда, когда их использует страница.',
} as const satisfies CatalogOf<MessageKey>;
