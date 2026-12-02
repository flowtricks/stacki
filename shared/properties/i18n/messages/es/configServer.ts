// Spanish `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Mayor petición de formulario o acción',
  'configServer.actionBodySizeHelp':
    'Lo máximo de datos, en bytes, que un formulario o acción puede enviar a una página generada bajo petición. Por defecto es 1 MB.',
  'configServer.allowedDomains': 'Hosts de reenvío permitidos',
  'configServer.allowedDomainsHelp': 'Hosts que un proxy delante de tu sitio puede nombrar al reenviar peticiones. Se escribe como código.',
  'configServer.allowedHosts': 'Direcciones de vista previa permitidas',
  'configServer.allowedHostsHelp':
    'Otros nombres con los que se puede abrir la vista previa, como mysite.test. Hace falta cuando un túnel o proxy reenvía hacia ella.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp':
    'Añade una política que indica a los navegadores qué scripts y estilos pueden ejecutarse. Las políticas detalladas se escriben como código.',
  'configServer.envSchemaHelp': 'Las variables de entorno que espera tu sitio, por nombre. Sus tipos y valores se quedan en el código y en los archivos .env.',
  'configServer.headers': 'Cabeceras de la vista previa',
  'configServer.headersHelp': 'Cabeceras HTTP adicionales que la vista previa envía con cada página. Se escriben como código.',
  'configServer.islandBodySize': 'Mayor petición de isla de servidor',
  'configServer.islandBodySizeHelp': 'Lo máximo de datos, en bytes, que una isla de servidor puede devolver. Por defecto es 1 MB.',
  'configServer.open': 'Abrir una pestaña del navegador',
  'configServer.openHelp': 'Abre tu navegador cuando arranca el servidor propio de Astro. La vista previa de Stacki no lo necesita.',
  'configServer.toolbarPlacement': 'Posición de la barra de herramientas',
  'configServer.toolbarPlacement.center': 'Abajo al centro',
  'configServer.toolbarPlacement.left': 'Abajo a la izquierda',
  'configServer.toolbarPlacement.right': 'Abajo a la derecha',
  'configServer.toolbarPlacementHelp': 'Dónde se coloca la barra de herramientas de Astro en la vista previa.',
  'configServer.validateSecrets': 'Comprobar secretos al iniciar',
  'configServer.validateSecretsHelp': 'Comprueba que las variables secretas estén presentes cuando arranca el sitio, no solo cuando una página las usa.',
} as const satisfies CatalogOf<MessageKey>;
