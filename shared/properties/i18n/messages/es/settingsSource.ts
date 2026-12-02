// Spanish `settingsSource` strings (review changes and the code view in Settings > Site and Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Código de {file}',
  'settingsSource.readOnly': 'Solo lectura',
  'settingsSource.readOnlyHelp': 'Stacki no puede guardar este archivo de forma segura ahora mismo, así que se muestra para leerlo.',
  'settingsSource.revert': 'Descartar cambios',
  'settingsSource.review.added': 'Líneas añadidas',
  'settingsSource.review.creates': 'Crea {file}',
  'settingsSource.review.edits': '{file}, desde la línea {line}',
  'settingsSource.review.more': { one: '{count} línea más', other: '{count} líneas más' },
  'settingsSource.review.removed': 'Líneas eliminadas',
  'settingsSource.review.same': 'No hay nada que cambiar: el archivo ya dice esto.',
  'settingsSource.save': 'Guardar',
} as const satisfies CatalogOf<MessageKey>;
