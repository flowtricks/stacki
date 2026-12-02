// Spanish `configVite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configVite';

export const messages = {
  'configVite.alias': 'Atajos de importación',
  'configVite.aliasHelp': 'Nombres cortos para carpetas, como @components → /src/components, para que las importaciones sean cortas.',
  'configVite.allowedHosts': 'Direcciones permitidas del servidor de desarrollo',
  'configVite.allowedHostsHelp': 'Otros nombres a los que responde el servidor de desarrollo de Vite, como mysite.test.',
  'configVite.assetsInlineLimit': 'Incrustar archivos pequeños (bytes)',
  'configVite.assetsInlineLimitHelp': 'Las imágenes y fuentes más pequeñas que esto van dentro del CSS o del script en lugar de ser archivos aparte.',
  'configVite.chunkSizeWarning': 'Aviso de script grande (kB)',
  'configVite.chunkSizeWarningHelp': 'La compilación avisa de cualquier script mayor que esto. No cambia nada en el sitio.',
  'configVite.cssCodeSplit': 'Dividir el CSS por página',
  'configVite.cssCodeSplitHelp': 'Cada página carga solo los estilos que usa. Desactivado pone todos los estilos en un solo archivo.',
  'configVite.cssMinify': 'Minificar CSS',
  'configVite.cssMinifyHelp': 'Reduce el tamaño de las hojas de estilo. Lightning CSS es la herramienta por defecto.',
  'configVite.cssTarget': 'Compatibilidad de CSS con navegadores',
  'configVite.cssTargetDefault': 'Igual que JavaScript',
  'configVite.cssTargetHelp':
    'Navegadores antiguos para los que escribir CSS, como safari15.4. El CSS más nuevo se reescribe para que esos navegadores lo entiendan.',
  'configVite.cssTransformer': 'Procesador de CSS',
  'configVite.cssTransformerHelp': 'La herramienta que procesa tu CSS al compilar: PostCSS o Lightning CSS.',
  'configVite.devSourcemap': 'Source maps de CSS en la vista previa',
  'configVite.devSourcemapHelp': 'Las herramientas del navegador muestran de qué archivo y línea viene cada estilo mientras ves la vista previa.',
  'configVite.minify': 'Minificar JavaScript',
  'configVite.minifyHelp': 'Reduce el tamaño de los scripts. Oxc es la herramienta por defecto.',
  'configVite.optimizeExclude': 'Omitir el empaquetado previo',
  'configVite.optimizeExcludeHelp': 'Paquetes que la vista previa debe cargar tal cual. Úsalo cuando un paquete falla tras el empaquetado previo.',
  'configVite.optimizeInclude': 'Empaquetar previamente paquetes',
  'configVite.optimizeIncludeHelp': 'Paquetes que se preparan de antemano, para que la vista previa arranque y se recargue más rápido.',
  'configVite.plugins': 'Plugins de Vite',
  'configVite.pluginsHelp': 'Plugins que tu astro.config añade a Vite, como Tailwind. Son código, así que aquí solo se enumeran.',
  'configVite.proxy': 'Proxy de la vista previa',
  'configVite.proxyHelp': 'Envía algunas peticiones de la vista previa a otro servidor, como una API. Se escribe como código.',
  'configVite.reportCompressedSize': 'Informar de los tamaños comprimidos',
  'configVite.reportCompressedSizeHelp':
    'Enumera el tamaño comprimido de cada archivo tras una compilación. Desactivado acelera un poco las compilaciones grandes.',
  'configVite.sourcemap': 'Source maps', // same
  'configVite.sourcemap.file': 'Archivos aparte',
  'configVite.sourcemap.hidden': 'Archivos, sin enlazar',
  'configVite.sourcemap.inline': 'Dentro de cada script',
  'configVite.sourcemapHelp':
    'Relaciona los scripts compilados con tu código para depurar. Cualquiera puede leerlos, así que déjalos desactivados en un sitio público.',
  'configVite.ssrExternal': 'Dejar fuera de la compilación del servidor',
  'configVite.ssrExternalHelp': 'Paquetes que se cargan tal cual cuando las páginas se generan bajo petición.',
  'configVite.ssrNoExternal': 'Incluir en la compilación del servidor',
  'configVite.ssrNoExternalHelp': 'Paquetes que se integran en el código del servidor en lugar de cargarse desde node_modules.',
  'configVite.target': 'Compatibilidad de JavaScript con navegadores',
  'configVite.targetHelp': 'Navegadores antiguos para los que escribir scripts, como es2020 o safari15.4. La sintaxis más nueva se reescribe para ellos.',
} as const satisfies CatalogOf<MessageKey>;
