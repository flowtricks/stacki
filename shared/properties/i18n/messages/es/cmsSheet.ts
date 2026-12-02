// Spanish `cmsSheet` strings. Held to English’s keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.link.credentials': 'Quita el nombre de usuario y la contraseña del enlace. Aquí solo funcionan los enlaces públicos.',
  'cmsSheet.link.empty': 'Pega un enlace a un Google Sheet o a un archivo CSV.',
  'cmsSheet.link.lookalike': 'Esa dirección solo se parece a Google Sheets. Copia el enlace desde Compartir en Google Sheets.',
  'cmsSheet.link.notALink': 'Esa no es una dirección web completa. Revisa el enlace y pégalo de nuevo.',
  'cmsSheet.link.notASheet': 'Es un enlace de Google, pero no a una hoja. Abre la hoja y copia su enlace.',
  'cmsSheet.link.notHttps': 'Aquí solo funcionan los enlaces con https://.',
  'cmsSheet.link.privateAddress': 'Ese enlace apunta a este ordenador o a una red privada. Aquí solo funcionan los enlaces públicos.',
  'cmsSheet.link.tooLong': 'Ese enlace es demasiado largo. Cópialo de nuevo desde Compartir en Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki no reconoce este enlace de Google Sheets. Cópialo desde Compartir en Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} aún no se ha obtenido en este ordenador. Usa Actualizar.',
  'cmsSheet.menu.openGoogle': 'Abrir en Google Sheets',
  'cmsSheet.menu.replace': 'Reemplazar enlace…',
  'cmsSheet.notASheet': '{collection} no es una fuente de hoja añadida por Stacki.',
  'cmsSheet.problem.movedAway': 'Ese enlace lleva a Stacki a otro sitio, y Stacki no lo sigue.',
  'cmsSheet.problem.notFound': 'Google Sheets no encuentra esta hoja. Revisa el enlace.',
  'cmsSheet.problem.notShared': 'Esta hoja no está compartida. Configúrala como “Cualquier persona con el enlace” (lector).',
  'cmsSheet.problem.webPage': 'Ese enlace abre una página web, no un archivo CSV.',
  'cmsSheet.refusal.addresses': 'Algunas filas de esta hoja no tienen dirección de página, o comparten una. Corrígelas en la hoja y cárgala de nuevo.',
  'cmsSheet.refusal.columnsChanged': 'Las columnas de esta hoja no coinciden. Cárgala de nuevo o usa una hoja con las mismas columnas.',
  'cmsSheet.refusal.unreadable': 'No se pudo leer esta hoja como una tabla.',
  'cmsSheet.replace.confirm': 'Reemplazar enlace',
  'cmsSheet.replace.tip': 'El nuevo enlace necesita las mismas columnas para que tus páginas sigan mostrando los valores correctos.',
  'cmsSheet.replace.title': 'Reemplazar el enlace de {collection}',
  'cmsSheet.settings.columnsInSheet': 'Las columnas de esta colección vienen de la hoja. Cámbialas allí y luego actualiza.',
  'cmsSheet.step.csvLink': 'Archivo CSV en {host}',
  'cmsSheet.step.firstTab': 'Primera pestaña',
  'cmsSheet.step.googleSheet': 'Google Sheet', // same
  'cmsSheet.step.link': 'Enlace',
  'cmsSheet.step.linkPlaceholder': 'Pega un enlace de Google Sheets o CSV',
  'cmsSheet.step.linkTip':
    'Comparte la hoja como “Cualquier persona con el enlace” (lector) o publícala en la web, y pega su enlace. Cualquier enlace CSV público también funciona. Solo datos públicos: sin inicio de sesión ni claves.',
  'cmsSheet.step.load': 'Cargar',
  'cmsSheet.step.loadAgain': 'Cargar de nuevo',
  'cmsSheet.step.publishedSheet': 'Google Sheet publicado',
  'cmsSheet.step.snapshot': 'Guardar una copia en el proyecto',
  'cmsSheet.step.snapshotTip':
    'Guarda las filas en {file}, para que tu sitio se siga compilando cuando no se pueda acceder a la hoja. Stacki actualiza la copia cada vez que actualiza.',
  'cmsSheet.step.tab': 'Pestaña {tab}',
  'cmsSheet.step.tabTip': 'Para usar otra pestaña, ábrela en Google Sheets y copia el enlace de nuevo.',
  'cmsSheet.undo.replace': 'Reemplazar enlace de la hoja',
} as const satisfies CatalogOf<MessageKey>;
