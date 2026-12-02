// Russian `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Это неполный веб-адрес. Проверьте ссылку и вставьте её снова.',
  'safeFetch.badContentType.other': 'Эта ссылка вернула не те данные, которые ожидал Stacki.',
  'safeFetch.badContentType.webPage': 'Эта ссылка открывает веб-страницу, а не файл с данными.',
  'safeFetch.badHeader': 'В ключе для этой ссылки есть символы, которые нельзя отправить. Проверьте его значение в настройках.',
  'safeFetch.badRedirect': 'Эта ссылка перенаправляет Stacki туда, куда он не пойдёт. Используйте конечный адрес.',
  'safeFetch.badResponse': 'Сайт прислал ответ, который Stacki не смог прочитать.',
  'safeFetch.blockedAddress': 'Эта ссылка ведёт на этот компьютер или в частную сеть, поэтому Stacki её не откроет.',
  'safeFetch.blockedPort': 'Stacki открывает ссылки только на стандартном защищённом порту или на порту выше 1023.',
  'safeFetch.blockedScheme': 'Stacki открывает только защищённые ссылки, которые начинаются с https://.',
  'safeFetch.busy': 'Stacki сейчас загружает слишком много всего сразу. Повторите попытку чуть позже.',
  'safeFetch.connectFailure': 'Не удалось подключиться к сайту. Проверьте ссылку и то, что компьютер подключён к интернету.',
  'safeFetch.credentialsInAddress': 'Уберите имя пользователя и пароль из ссылки. Ключ лучше отправлять в заголовке.',
  'safeFetch.dnsFailure': 'Stacki не нашёл этот сайт. Проверьте ссылку на опечатки.',
  'safeFetch.httpStatus': 'Сайт ответил ошибкой ({status}).',
  'safeFetch.rateLimited': 'Stacki слишком часто обращался к этому сайту. Повторите попытку чуть позже.',
  'safeFetch.timeout': 'Сайт не ответил за {seconds} с.',
  'safeFetch.tlsFailure': 'Не удалось проверить сертификат безопасности сайта, поэтому Stacki его не открыл.',
  'safeFetch.tooLarge': 'Ответ больше {size}, а столько Stacki не читает.',
  'safeFetch.tooManyRedirects': 'Эта ссылка перенаправляет слишком много раз.',
} as const satisfies CatalogOf<MessageKey>;
