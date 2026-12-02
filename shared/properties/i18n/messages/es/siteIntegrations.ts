// Spanish `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Añadir a {option}',
  'siteIntegrations.addItemPlaceholder': 'Añadir…',
  'siteIntegrations.codeHelp': 'El código lo calcula, así que Stacki lo muestra pero no lo cambia. Ábrelo como código para editarlo.',
  'siteIntegrations.done.option': 'Opción del complemento guardada.',
  'siteIntegrations.done.remove': 'Complemento quitado de astro.config.',
  'siteIntegrations.error.code': 'Este complemento está escrito de una forma que Stacki no puede cambiar con seguridad. Cámbialo como código.',
  'siteIntegrations.error.undo': 'No se pudo deshacer ese cambio del complemento. Puede que astro.config haya cambiado desde entonces.',
  'siteIntegrations.invalidNumber': '{option} acepta un número.',
  'siteIntegrations.notDirect':
    'Este complemento lo añade el código (tras una condición o en una lista creada por código), así que aquí se muestra, no se cambia.',
  'siteIntegrations.option.exclude': 'Archivos que se excluyen',
  'siteIntegrations.option.include': 'Archivos que se incluyen',
  'siteIntegrations.option.mdx.gfm': 'Markdown estilo GitHub',
  'siteIntegrations.option.mdx.optimize': 'Optimizar la salida',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Resaltado de código',
  'siteIntegrations.option.preact.compat': 'Compatibilidad con React',
  'siteIntegrations.option.sitemap.changefreq': 'Frecuencia de cambio',
  'siteIntegrations.option.sitemap.customPages': 'Páginas adicionales',
  'siteIntegrations.option.sitemap.entryLimit': 'Páginas por archivo sitemap',
  'siteIntegrations.option.sitemap.filter': 'Páginas que se excluyen',
  'siteIntegrations.option.sitemap.i18n': 'Idiomas',
  'siteIntegrations.option.sitemap.lastmod': 'Último cambio',
  'siteIntegrations.option.sitemap.priority': 'Prioridad',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Estilos base',
  'siteIntegrations.options': 'Opciones',
  'siteIntegrations.remove': 'Quitar {name}',
  'siteIntegrations.removeItem': 'Quitar {item}',
  'siteIntegrations.resolvedHelp': 'El valor que le da astro.config, leído del archivo sin ejecutarlo.',
  'siteIntegrations.undo.option': 'Cambiar opción del complemento',
  'siteIntegrations.undo.remove': 'Quitar complemento',
} as const satisfies CatalogOf<MessageKey>;
