// Spanish `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Espacio de trabajo de Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp':
    'Permite que las herramientas de desarrollo de Chrome guarden los cambios directamente en los archivos de tu proyecto durante la vista previa.',
  'configExperimental.clientPrerender': 'Prerrenderizar páginas enlazadas',
  'configExperimental.clientPrerenderHelp':
    'Los navegadores compatibles cargan por completo las páginas precargadas con antelación, así que se abren al instante. Funciona con Precarga.',
  'configExperimental.collectionStorage': 'Archivos del almacén de contenido',
  'configExperimental.collectionStorage.chunked': 'Dividido en partes',
  'configExperimental.collectionStorage.single': 'Un solo archivo',
  'configExperimental.collectionStorageHelp':
    'Divide un almacén de contenido muy grande en archivos más pequeños, para alojamientos que limitan el tamaño de archivo.',
  'configExperimental.contentIntellisense': 'Sugerencias en el editor de contenido',
  'configExperimental.contentIntellisenseHelp': 'Los editores de código sugieren campos mientras escribes archivos de contenido como Markdown.',
  'configExperimental.incrementalBuild': 'Compilaciones incrementales',
  'configExperimental.incrementalBuildHelp': 'Omite las páginas cuyos datos y código no han cambiado desde la última compilación.',
  'configExperimental.legacyCollections': 'Colecciones de contenido antiguas',
  'configExperimental.legacyCollectionsHelp': 'Mantiene funcionando las colecciones de contenido escritas para Astro 4 mientras las migras.',
  'configExperimental.parallelPrerender': 'Compilar en varios núcleos',
  'configExperimental.parallelPrerenderHelp': 'Compila páginas en varios núcleos de CPU a la vez. Más rápido para sitios grandes, pero usa más memoria.',
  'configExperimental.redirectPage': 'Página de redirección personalizada',
  'configExperimental.redirectPageHelp': 'Usa tu propio src/pages/3xx.astro para las páginas que crean las redirecciones.',
  'configExperimental.svgOptimizer': 'Optimizador de SVG',
  'configExperimental.svgOptimizerHelp': 'Reduce el tamaño de los archivos SVG al compilar el sitio. Se escribe como código.',
} as const satisfies CatalogOf<MessageKey>;
