// Spanish `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Esa no es una dirección web completa. Revisa el enlace y pégalo de nuevo.',
  'safeFetch.badContentType.other': 'Ese enlace no devolvió el tipo de datos que Stacki esperaba.',
  'safeFetch.badContentType.webPage': 'Ese enlace abre una página web, no un archivo de datos.',
  'safeFetch.badHeader': 'Una clave de este enlace tiene caracteres que no se pueden enviar. Revisa su valor en Ajustes.',
  'safeFetch.badRedirect': 'Ese enlace lleva a Stacki a un sitio que no va a seguir. Usa la dirección final.',
  'safeFetch.badResponse': 'Ese sitio web envió una respuesta que Stacki no pudo leer.',
  'safeFetch.blockedAddress': 'Ese enlace apunta a este ordenador o a una red privada, así que Stacki no lo abrirá.',
  'safeFetch.blockedPort': 'Stacki solo abre enlaces en el puerto seguro estándar o en un puerto superior a 1023.',
  'safeFetch.blockedScheme': 'Stacki solo abre enlaces seguros que empiezan por https://.',
  'safeFetch.busy': 'Stacki está obteniendo muchas cosas a la vez. Inténtalo de nuevo en un momento.',
  'safeFetch.connectFailure': 'No se pudo acceder a ese sitio web. Revisa el enlace y que este ordenador tenga conexión.',
  'safeFetch.credentialsInAddress': 'Quita el nombre de usuario y la contraseña del enlace. Envía una clave en un encabezado.',
  'safeFetch.dnsFailure': 'Stacki no encontró ese sitio web. Revisa que el enlace no tenga errores de escritura.',
  'safeFetch.httpStatus': 'Ese sitio web respondió con un error ({status}).',
  'safeFetch.rateLimited': 'Stacki consultó ese sitio web demasiadas veces. Inténtalo de nuevo en un momento.',
  'safeFetch.timeout': 'Ese sitio web no respondió en {seconds} segundos.',
  'safeFetch.tlsFailure': 'No se pudo comprobar el certificado de seguridad de ese sitio web, así que Stacki no lo abrió.',
  'safeFetch.tooLarge': 'Esa respuesta es mayor que {size}, más de lo que Stacki lee.',
  'safeFetch.tooManyRedirects': 'Ese enlace redirige demasiadas veces.',
} as const satisfies CatalogOf<MessageKey>;
