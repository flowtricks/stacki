// Spanish `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'El paquete que ejecuta tu sitio en su alojamiento. Se configura al publicar.',
  'configSite.buildAssets': 'Nombre de la carpeta de recursos',
  'configSite.buildAssetsHelp': 'La carpeta donde van los estilos y scripts compilados, como _astro. Cámbiala solo si tu alojamiento necesita otro nombre.',
  'configSite.buildConcurrency': 'Páginas compiladas a la vez',
  'configSite.buildConcurrencyHelp':
    'Cuántas páginas se compilan en paralelo. Déjalo en 1 salvo que las compilaciones sean lentas y tu equipo tenga memoria de sobra.',
  'configSite.buildRedirects': 'Compilar páginas de redirección',
  'configSite.buildRedirectsHelp':
    'Crea una página pequeña por cada redirección al compilar el sitio. Desactívalo si tu alojamiento resuelve las redirecciones por sí mismo.',
  'configSite.cacheDir': 'Carpeta de caché',
  'configSite.cacheDirHelp': 'Donde Astro guarda archivos entre compilaciones para que la siguiente sea más rápida.',
  'configSite.compressHtml': 'Comprimir HTML',
  'configSite.compressHtml.jsx': 'Conservar espacios entre palabras',
  'configSite.compressHtmlHelp': 'Quita los espacios sobrantes del HTML de tus páginas para que carguen un poco más rápido.',
  'configSite.integrationsHelp': 'Complementos que amplían Astro, como el mapa del sitio o React.',
  'configSite.outDir': 'Carpeta de compilación',
  'configSite.outDirHelp': 'Donde se guarda el sitio compilado, como ./dist. Esto es lo que se publica.',
  'configSite.outputHelp': 'Si las páginas se compilan de antemano o se generan al visitarlas. Lo define cómo se publica el sitio.',
  'configSite.prerenderConflict': 'Cuando dos páginas comparten dirección',
  'configSite.prerenderConflict.error': 'Detener la compilación',
  'configSite.prerenderConflict.ignore': 'Ignorarlo',
  'configSite.prerenderConflict.warn': 'Avisar y continuar',
  'configSite.prerenderConflictHelp': 'Qué ocurre cuando una página compilada y una generada bajo petición tienen la misma dirección.',
  'configSite.publicDir': 'Carpeta pública',
  'configSite.publicDirHelp': 'Los archivos de aquí se copian al sitio tal cual, como favicon.ico o robots.txt.',
  'configSite.redirectsHelp': 'Direcciones que envían a los visitantes a otras páginas.',
  'configSite.root': 'Carpeta del proyecto',
  'configSite.rootHelp': 'La carpeta que Astro trata como el proyecto. Stacki abre el proyecto desde su propia carpeta.',
  'configSite.scopedStyleStrategy': 'Método de estilos de componente',
  'configSite.scopedStyleStrategy.attribute': 'Atributos de datos',
  'configSite.scopedStyleStrategy.class': 'Nombres de clase',
  'configSite.scopedStyleStrategy.where': 'Selectores de baja prioridad',
  'configSite.scopedStyleStrategyHelp':
    'Cómo Astro limita los estilos de un componente a ese componente. Cámbialo solo si los estilos se pisan de forma inesperada.',
  'configSite.srcDir': 'Carpeta de origen',
  'configSite.srcDirHelp': 'Donde viven tus páginas, componentes y plantillas, como ./src.',
} as const satisfies CatalogOf<MessageKey>;
