// Spanish `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Cerrar',
  'configSection.cluster.bodyLimits': 'Límites de tamaño de las solicitudes',
  'configSection.cluster.browserTargets': 'Navegadores de destino',
  'configSection.cluster.buildOutput': 'Salida de compilación',
  'configSection.cluster.building': 'Compilación',
  'configSection.cluster.codeBlocks': 'Bloques de código',
  'configSection.cluster.dependencies': 'Dependencias',
  'configSection.cluster.devServer': 'Servidor de desarrollo',
  'configSection.cluster.elsewhere': 'Se define en otras pantallas',
  'configSection.cluster.folders': 'Carpetas',
  'configSection.cluster.layoutFit': 'Diseño y ajuste',
  'configSection.cluster.plugins': 'Plugins', // same
  'configSection.cluster.remoteImages': 'Imágenes remotas',
  'configSection.done': 'Listo',
  'configSection.inSection': 'En {section}',
  'configSection.more': 'Más opciones',
  'configSection.pending': {
    one: '{count} cambio por revisar',
    other: '{count} cambios por revisar',
  },
  'configSection.reset': 'Restablecer sección',
  'configSection.resetHelp': 'Devuelve todas las opciones de aquí al valor predeterminado de Astro. Revisas el cambio antes de guardarlo.',
  'configSection.summary.code': '{label} definido en código',
  'configSection.summary.default': 'Predeterminado',
  'configSection.summary.entries': {
    one: '{label}: {count} entrada',
    other: '{label}: {count} entradas',
  },
  'configSection.summary.imageDomains': {
    one: 'Imágenes remotas de {count} sitio',
    other: 'Imágenes remotas de {count} sitios',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} idioma',
    other: '{count} idiomas',
  },
  'configSection.summary.more': '+{count} más',
  'configSection.summary.off': '{label} desactivado',
  'configSection.summary.on': '{label} activado',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Son más cambios de los que caben en un guardado. Pulsa Listo para algunos primero y luego para el resto.',
} as const satisfies CatalogOf<MessageKey>;
