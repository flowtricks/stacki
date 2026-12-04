// Spanish `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Mostrar sus fuentes',
  'fontOrigins.adobe.notFound': 'Adobe Fonts no tiene ningún proyecto web publicado con este ID. Revisa el ID y publica el proyecto en fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID del proyecto web',
  'fontOrigins.adobe.projectHelp':
    'En fonts.adobe.com, abre Mis Adobe Fonts y luego Proyectos web. El ID es el código corto que aparece junto a tu proyecto. No es una contraseña: todas las páginas que usan el proyecto lo muestran. Stacki nunca te pide tu contraseña de Adobe.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki no puede leer este proveedor, así que lo deja tal como está. Cámbialo en el código.',
  'fontOrigins.draft.package': 'Elige el paquete del que viene la fuente.',
  'fontOrigins.draft.project': 'Escribe el ID de tu proyecto web de Adobe Fonts.',
  'fontOrigins.freeCommercial': 'Gratis para uso comercial',
  'fontOrigins.fromProvider': 'De {provider}',
  'fontOrigins.package.add': 'Añadir un paquete…',
  'fontOrigins.package.choose': 'Elige un paquete',
  'fontOrigins.package.chooseFamily': 'Elige una fuente',
  'fontOrigins.package.family': 'Fuente',
  'fontOrigins.package.familyHelp': 'Las fuentes que declara la hoja de estilos del paquete.',
  'fontOrigins.package.none': 'Este proyecto aún no tiene paquetes de fuentes.',
  'fontOrigins.package.notInstalled': 'En package.json, aún sin instalar',
  'fontOrigins.package.package': 'Paquete',
  'fontOrigins.package.packageHelp':
    'Paquetes de fuentes que tu proyecto incluye en package.json. Al compilar el sitio, Astro lee los archivos de la fuente desde el paquete.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Puede que no sea compatible',
  'fontOrigins.support.missing': '{name} no está en esta fuente, así que no tiene efecto.',
  'fontOrigins.support.remove': 'Quitar {name}',
  'fontOrigins.support.unknown': 'No se pudo comprobar qué admite esta fuente.',
} as const satisfies CatalogOf<MessageKey>;
