// Spanish `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.format': 'Formatear',
  'formatting.action.formatWith': 'Formatear con {formatter}',
  'formatting.choice.none': 'Sin formateador',
  'formatting.choice.notInstalled': 'No instalado en este proyecto',
  'formatting.choice.project': 'De este proyecto',
  'formatting.choice.projectDetected': 'De este proyecto ({formatter})',
  'formatting.choice.projectNothing': 'De este proyecto (no se encontró ninguno)',
  'formatting.create.label': 'Formateador',
  'formatting.error.busy': 'Otro formateo sigue en curso. Inténtalo de nuevo en un momento.',
  'formatting.error.failed': '{formatter} no pudo formatear este código.',
  'formatting.error.failedDetail': '{formatter} no pudo formatear este código: {detail}',
  'formatting.error.nodeMissing': 'No se encontró Node.js, así que el formateador no pudo ejecutarse.',
  'formatting.error.outputInvalid': '{formatter} respondió con algo que no es código, así que no se cambió nada.',
  'formatting.error.outputTooLarge': '{formatter} respondió con más texto del que Stacki acepta, así que no se cambió nada.',
  'formatting.error.timeout': '{formatter} tardó más de 10 segundos y se detuvo.',
  'formatting.error.tooLarge': 'Este código es demasiado grande para formatearlo.',
  'formatting.formatterFallback': 'El formateador',
  'formatting.reason.failedInfo': 'Stacki no pudo leer el formateador de este proyecto.',
  'formatting.reason.noProject': 'Abre un proyecto para formatear su código.',
  'formatting.reason.nothing': 'Este proyecto no tiene formateador. Elige uno en Ajustes > Ajustes del editor.',
  'formatting.reason.notInstalled': '{formatter} no está instalado en este proyecto. Instálalo y vuelve a intentarlo.',
  'formatting.reason.other': 'Este proyecto formatea con {formatter}, que Stacki aún no puede ejecutar.',
  'formatting.reason.reading': 'Comprobando el formateador de este proyecto…',
  'formatting.reason.setting': 'El formateo está desactivado para este proyecto en Ajustes > Ajustes del editor.',
  'formatting.reason.unhosted': 'El formateo se ejecuta en la app de Stacki, con el formateador del propio proyecto.',
  'formatting.reason.unsupported': '{formatter} no formatea archivos {extension}.',
  'formatting.reason.unsupportedFile': '{formatter} no formatea este código.',
  'formatting.settings.formatOnSave.info':
    'Formatea un archivo del editor de Archivos cada vez que se guarda. Si el formateo falla, el archivo se guarda tal como lo escribiste.',
  'formatting.settings.formatOnSave.label': 'Formatear al guardar',
  'formatting.settings.formatter.info': 'Formatea el código con el formateador instalado en este proyecto, usando sus propios ajustes. Atajo: {shortcut}.',
  'formatting.settings.formatter.label': 'Formateador',
  'formatting.settings.noProject': 'Abre un proyecto para elegir su formateador.',
  'formatting.settings.saveFailed': 'Stacki no pudo guardar el ajuste del formateador.',
  'formatting.settings.unreadable':
    'No se pudo leer el ajuste del formateador del proyecto, así que se usan los valores por defecto. Un cambio aquí lo reemplaza.',
} as const satisfies CatalogOf<MessageKey>;
