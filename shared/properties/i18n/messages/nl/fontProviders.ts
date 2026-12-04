// Dutch `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Lettertypen tonen',
  'fontProviders.adobe.notFound': 'Adobe Fonts heeft geen gepubliceerd webproject met deze ID. Controleer de ID en publiceer het project op fonts.adobe.com.',
  'fontProviders.adobe.project': 'Webproject-ID',
  'fontProviders.adobe.projectHelp':
    'Open op fonts.adobe.com Mijn Adobe Fonts en daarna Webprojecten. De ID is de korte code die bij je project staat. Het is geen wachtwoord: elke pagina die het project gebruikt, toont hem. Stacki vraagt nooit om je Adobe-wachtwoord.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki kan deze aanbieder niet lezen en laat hem dus zoals hij is. Wijzig hem in de code.',
  'fontProviders.draft.package': 'Kies het pakket waar het lettertype uit komt.',
  'fontProviders.draft.project': 'Typ de ID van je Adobe Fonts-webproject.',
  'fontProviders.freeCommercial': 'Gratis voor commercieel gebruik',
  'fontProviders.fromProvider': 'Van {provider}',
  'fontProviders.package.add': 'Pakket toevoegen…',
  'fontProviders.package.choose': 'Kies een pakket',
  'fontProviders.package.chooseFamily': 'Kies een lettertype',
  'fontProviders.package.family': 'Lettertype',
  'fontProviders.package.familyHelp': 'De lettertypen die het stylesheet van het pakket declareert.',
  'fontProviders.package.none': 'Nog geen lettertypepakketten in dit project.',
  'fontProviders.package.notInstalled': 'In package.json, nog niet geïnstalleerd',
  'fontProviders.package.package': 'Pakket',
  'fontProviders.package.packageHelp':
    'Lettertypepakketten die je project in package.json noemt. Wanneer de site wordt gebouwd, leest Astro de bestanden van het lettertype uit het pakket.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Mogelijk niet ondersteund',
  'fontProviders.support.missing': '{name} zit niet in dit lettertype, dus het heeft geen effect.',
  'fontProviders.support.remove': '{name} weghalen',
  'fontProviders.support.unknown': 'Kon niet controleren wat dit lettertype ondersteunt.',
} as const satisfies CatalogOf<MessageKey>;
