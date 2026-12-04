// German `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Schriften anzeigen',
  'fontProviders.adobe.notFound':
    'Adobe Fonts hat kein veröffentlichtes Webprojekt mit dieser ID. Prüfe die ID und veröffentliche das Projekt auf fonts.adobe.com.',
  'fontProviders.adobe.project': 'Webprojekt-ID',
  'fontProviders.adobe.projectHelp':
    'Öffne auf fonts.adobe.com Meine Adobe Fonts und dann Webprojekte. Die ID ist der kurze Code, der bei deinem Projekt steht. Sie ist kein Passwort: Jede Seite, die das Projekt nutzt, zeigt sie. Stacki fragt nie nach deinem Adobe-Passwort.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki kann diesen Anbieter nicht lesen und lässt ihn deshalb so, wie er ist. Ändere ihn im Code.',
  'fontProviders.draft.package': 'Wähle das Paket, aus dem die Schrift stammt.',
  'fontProviders.draft.project': 'Gib die ID deines Adobe-Fonts-Webprojekts ein.',
  'fontProviders.freeCommercial': 'Kostenlos für kommerzielle Nutzung',
  'fontProviders.fromProvider': 'Von {provider}',
  'fontProviders.package.add': 'Paket hinzufügen…',
  'fontProviders.package.choose': 'Paket wählen',
  'fontProviders.package.chooseFamily': 'Schrift wählen',
  'fontProviders.package.family': 'Schrift',
  'fontProviders.package.familyHelp': 'Die Schriften, die das Stylesheet des Pakets deklariert.',
  'fontProviders.package.none': 'Noch keine Schriftpakete in diesem Projekt.',
  'fontProviders.package.notInstalled': 'In package.json, aber noch nicht installiert',
  'fontProviders.package.package': 'Paket',
  'fontProviders.package.packageHelp':
    'Schriftpakete, die dein Projekt in package.json aufführt. Beim Build der Website liest Astro die Schriftdateien aus dem Paket.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Evtl. nicht unterstützt',
  'fontProviders.support.missing': '{name} ist nicht in dieser Schrift enthalten und hat daher keine Wirkung.',
  'fontProviders.support.remove': '{name} entfernen',
  'fontProviders.support.unknown': 'Konnte nicht prüfen, was diese Schrift unterstützt.',
} as const satisfies CatalogOf<MessageKey>;
