// Spanish `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Añadir soporte de Astro a Prettier',
  'formatting.astro.added': 'Prettier ya formatea archivos .astro.',
  'formatting.astro.adding': 'Añadiendo soporte de Astro a Prettier…',
  'formatting.astro.copy': 'Copiar líneas',
  'formatting.astro.failed': 'Stacki no pudo añadir soporte de Astro a Prettier.',
  'formatting.astro.failedDetail': 'Stacki no pudo añadir soporte de Astro a Prettier: {detail}',
  'formatting.astro.manualBody':
    'Esta configuración de Prettier está escrita como código, así que Stacki te la deja a ti. Añádele estas líneas y vuelve a formatear.',
  'formatting.astro.manualTitle': 'Añade estas líneas a {file}',
  'formatting.choice.none': 'Sin formateador',
  'formatting.choice.notInstalled': 'No instalado en este proyecto',
  'formatting.choice.project': 'De este proyecto',
  'formatting.choice.projectDetected': 'De este proyecto ({formatter})',
  'formatting.choice.projectNothing': 'De este proyecto (no se encontró ninguno)',
  'formatting.create.label': 'Formateador',
  'formatting.formatterFallback': 'El formateador',
  'formatting.reason.astroSupport': 'Prettier necesita su plugin de Astro para formatear archivos .astro.',
  'formatting.reason.notInstalled': '{formatter} no está instalado en este proyecto. Instálalo y vuelve a intentarlo.',
  'formatting.reason.other': 'Este proyecto formatea con {formatter}, que Stacki aún no puede ejecutar.',
  'formatting.reason.setting': 'El formateo está desactivado para este proyecto en Ajustes > Ajustes del editor.',
  'formatting.settings.formatter.info': 'Formatea el código con el formateador instalado en este proyecto, usando sus propios ajustes. Atajo: {shortcut}.',
  'formatting.settings.formatter.label': 'Formateador',
  'formatting.settings.saveFailed': 'Stacki no pudo guardar el ajuste del formateador.',
  'formatting.settings.unreadable':
    'No se pudo leer el ajuste del formateador del proyecto, así que se usan los valores por defecto. Un cambio aquí lo reemplaza.',
} as const satisfies CatalogOf<MessageKey>;
