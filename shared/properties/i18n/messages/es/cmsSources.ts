// Spanish `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'No se pudo leer {collection}: {detail}',
  'cmsSources.backend.readOnly': '{collection} es de solo lectura aquí.',
  'cmsSources.kind.codeLoader': 'Creada con código',
  'cmsSources.kind.connectedCms': 'CMS conectado',
  'cmsSources.kind.contentCollection': 'Colección',
  'cmsSources.kind.csvFile': 'Archivo de hoja de cálculo (CSV)',
  'cmsSources.kind.dataFile': 'Archivo de datos',
  'cmsSources.kind.restApi': 'API (enlace JSON)',
  'cmsSources.kind.rssFeed': 'Feed de blog o noticias (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet o enlace CSV',
  'cmsSources.readOnly.builtByCode': 'El código de este sitio crea estas filas, así que no se pueden cambiar aquí.',
  'cmsSources.readOnly.differsFromBuild': 'Tu sitio lee este archivo de otra forma que Stacki, así que la edición está desactivada para proteger cada fila.',
  'cmsSources.readOnly.label': 'Solo lectura',
  'cmsSources.readOnly.parserFailed': 'No se pudo leer este archivo: {detail}',
  'cmsSources.readOnly.refused': 'Esta colección es de solo lectura.',
  'cmsSources.readOnly.webSource': 'Estas filas vienen de la web. Cámbialas donde están.',
  'cmsSources.refresh.action': 'Actualizar',
  'cmsSources.refresh.done': 'Todo al día.',
  'cmsSources.refresh.failed': 'No se pudo actualizar. Se muestran las últimas filas.',
  'cmsSources.refresh.local': 'Estas filas están en los archivos de tu sitio.',
  'cmsSources.refresh.never': 'Aún no se ha obtenido',
  'cmsSources.refresh.nothing': 'Nada que actualizar. Estas filas están en los archivos de tu sitio.',
  'cmsSources.refresh.running': 'Actualizando…',
  'cmsSources.refresh.stale': 'No se pudo actualizar. Se muestran los datos de {time}.',
  'cmsSources.refresh.updated': 'Actualizado {time}',
  'cmsSources.skipped': {
    one: '{count} fila no tiene id ni slug, o lo repite, así que tu sitio la omite.',
    other: '{count} filas no tienen id ni slug, o lo repiten, así que tu sitio las omite.',
  },
  'cmsSources.support.astroMissing': 'Instala primero los paquetes de este sitio.',
  'cmsSources.support.needsAstro5': 'Requiere Astro 5 o posterior.',
} as const satisfies CatalogOf<MessageKey>;
