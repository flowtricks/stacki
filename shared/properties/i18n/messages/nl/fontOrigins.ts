// Dutch `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Lettertypen tonen',
  'fontOrigins.adobe.notFound': 'Adobe Fonts heeft geen gepubliceerd webproject met deze ID. Controleer de ID en publiceer het project op fonts.adobe.com.',
  'fontOrigins.adobe.project': 'Webproject-ID',
  'fontOrigins.adobe.projectHelp':
    'Open op fonts.adobe.com Mijn Adobe Fonts en daarna Webprojecten. De ID is de korte code die bij je project staat. Het is geen wachtwoord: elke pagina die het project gebruikt, toont hem. Stacki vraagt nooit om je Adobe-wachtwoord.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki kan deze aanbieder niet lezen en laat hem dus zoals hij is. Wijzig hem in de code.',
  'fontOrigins.draft.package': 'Kies het pakket waar het lettertype uit komt.',
  'fontOrigins.draft.project': 'Typ de ID van je Adobe Fonts-webproject.',
  'fontOrigins.freeCommercial': 'Gratis voor commercieel gebruik',
  'fontOrigins.fromProvider': 'Van {provider}',
  'fontOrigins.package.add': 'Pakket toevoegen…',
  'fontOrigins.package.choose': 'Kies een pakket',
  'fontOrigins.package.chooseFamily': 'Kies een lettertype',
  'fontOrigins.package.family': 'Lettertype',
  'fontOrigins.package.familyHelp': 'De lettertypen die het stylesheet van het pakket declareert.',
  'fontOrigins.package.none': 'Nog geen lettertypepakketten in dit project.',
  'fontOrigins.package.notInstalled': 'In package.json, nog niet geïnstalleerd',
  'fontOrigins.package.package': 'Pakket',
  'fontOrigins.package.packageHelp':
    'Lettertypepakketten die je project in package.json noemt. Wanneer de site wordt gebouwd, leest Astro de bestanden van het lettertype uit het pakket.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Mogelijk niet ondersteund',
  'fontOrigins.support.missing': '{name} zit niet in dit lettertype, dus het heeft geen effect.',
  'fontOrigins.support.remove': '{name} weghalen',
  'fontOrigins.support.unknown': 'Kon niet controleren wat dit lettertype ondersteunt.',
} as const satisfies CatalogOf<MessageKey>;
