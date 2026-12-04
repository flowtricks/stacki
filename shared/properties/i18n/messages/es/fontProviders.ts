// Spanish `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Mostrar sus fuentes',
  'fontProviders.adobe.notFound': 'Adobe Fonts no tiene ningún proyecto web publicado con este ID. Revisa el ID y publica el proyecto en fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID del proyecto web',
  'fontProviders.adobe.projectHelp':
    'En fonts.adobe.com, abre Mis Adobe Fonts y luego Proyectos web. El ID es el código corto que aparece junto a tu proyecto. No es una contraseña: todas las páginas que usan el proyecto lo muestran. Stacki nunca te pide tu contraseña de Adobe.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki no puede leer este proveedor, así que lo deja tal como está. Cámbialo en el código.',
  'fontProviders.draft.package': 'Elige el paquete del que viene la fuente.',
  'fontProviders.draft.project': 'Escribe el ID de tu proyecto web de Adobe Fonts.',
  'fontProviders.freeCommercial': 'Gratis para uso comercial',
  'fontProviders.fromProvider': 'De {provider}',
  'fontProviders.package.add': 'Añadir un paquete…',
  'fontProviders.package.choose': 'Elige un paquete',
  'fontProviders.package.chooseFamily': 'Elige una fuente',
  'fontProviders.package.family': 'Fuente',
  'fontProviders.package.familyHelp': 'Las fuentes que declara la hoja de estilos del paquete.',
  'fontProviders.package.none': 'Este proyecto aún no tiene paquetes de fuentes.',
  'fontProviders.package.notInstalled': 'En package.json, aún sin instalar',
  'fontProviders.package.package': 'Paquete',
  'fontProviders.package.packageHelp':
    'Paquetes de fuentes que tu proyecto incluye en package.json. Al compilar el sitio, Astro lee los archivos de la fuente desde el paquete.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Puede que no sea compatible',
  'fontProviders.support.missing': '{name} no está en esta fuente, así que no tiene efecto.',
  'fontProviders.support.remove': 'Quitar {name}',
  'fontProviders.support.unknown': 'No se pudo comprobar qué admite esta fuente.',
} as const satisfies CatalogOf<MessageKey>;
