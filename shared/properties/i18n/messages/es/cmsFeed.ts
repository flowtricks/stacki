// Spanish `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID de la entrada',
  'cmsFeed.idFrom.link': 'Enlace de la entrada',
  'cmsFeed.idFrom.title': 'Título de la entrada',
  'cmsFeed.menu.open': 'Abrir feed en el navegador',
  'cmsFeed.menu.replace': 'Reemplazar enlace…',
  'cmsFeed.notFeedSource': '{collection} no es una fuente de feed.',
  'cmsFeed.pageWithoutFeed': 'Esa página no indica ningún feed. Pega la dirección del propio feed.',
  'cmsFeed.problem.badCharacter': 'Este feed tiene un carácter que no se permite en un feed (línea {line}, columna {column}).',
  'cmsFeed.problem.declarations': 'Este feed declara sus propias entidades, que Stacki no lee por seguridad.',
  'cmsFeed.problem.malformed': 'Este feed tiene un error en su marcado (línea {line}, columna {column}).',
  'cmsFeed.problem.notFeed': 'Ese enlace abre un archivo, pero no un feed RSS ni Atom.',
  'cmsFeed.problem.notUtf8': 'Este feed no es texto UTF-8 válido.',
  'cmsFeed.problem.otherEncoding': 'Este feed no está guardado como texto UTF-8. Pide a su responsable que lo publique en UTF-8.',
  'cmsFeed.problem.tooBig': 'Este feed está construido de una forma demasiado grande para leerlo con seguridad (línea {line}, columna {column}).',
  'cmsFeed.problem.tooLarge': 'Este feed pesa más de 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Este feed tiene más de 1000 entradas.',
  'cmsFeed.refresh.done': {
    one: 'Feed actualizado: {count} entrada.',
    other: 'Feed actualizado: {count} entradas.',
  },
  'cmsFeed.remove.tip': 'La copia guardada de las entradas también se elimina. Deshacer lo recupera todo.',
  'cmsFeed.replace.action': 'Reemplazar',
  'cmsFeed.replace.title': 'Reemplazar enlace del feed',
  'cmsFeed.step.address': 'Dirección del feed o del sitio web',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Feed', // same
  'cmsFeed.step.chooseTip': 'Este sitio web ofrece {count} feeds. Elige uno.',
  'cmsFeed.step.find': 'Buscar feed',
  'cmsFeed.step.idFrom': 'Direcciones de página desde',
  'cmsFeed.step.itemsMax': 'Entradas que conservar',
  'cmsFeed.step.itemsMaxTip': 'Las entradas más recientes, hasta 200.',
  'cmsFeed.step.plainTextTip': 'Las entradas se guardan como texto sin formato: se omite su formato.',
  'cmsFeed.step.postCount': {
    one: '{count} entrada',
    other: '{count} entradas',
  },
  'cmsFeed.step.preview': 'Primeras entradas de {title}',
  'cmsFeed.step.snapshot': 'Guardar una copia en el sitio',
  'cmsFeed.step.snapshotTip': 'Si no se puede acceder al feed cuando se genera el sitio, se usa esta copia guardada.',
  'cmsFeed.step.suggested': 'Sugerido',
  'cmsFeed.undo.replace': 'Reemplazar enlace del feed',
} as const satisfies CatalogOf<MessageKey>;
