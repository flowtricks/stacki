// German `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Schriften anzeigen',
  'fontOrigins.adobe.notFound':
    'Adobe Fonts hat kein veröffentlichtes Webprojekt mit dieser ID. Prüfe die ID und veröffentliche das Projekt auf fonts.adobe.com.',
  'fontOrigins.adobe.project': 'Webprojekt-ID',
  'fontOrigins.adobe.projectHelp':
    'Öffne auf fonts.adobe.com Meine Adobe Fonts und dann Webprojekte. Die ID ist der kurze Code, der bei deinem Projekt steht. Sie ist kein Passwort: Jede Seite, die das Projekt nutzt, zeigt sie. Stacki fragt nie nach deinem Adobe-Passwort.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki kann diesen Anbieter nicht lesen und lässt ihn deshalb so, wie er ist. Ändere ihn im Code.',
  'fontOrigins.draft.package': 'Wähle das Paket, aus dem die Schrift stammt.',
  'fontOrigins.draft.project': 'Gib die ID deines Adobe-Fonts-Webprojekts ein.',
  'fontOrigins.freeCommercial': 'Kostenlos für kommerzielle Nutzung',
  'fontOrigins.fromProvider': 'Von {provider}',
  'fontOrigins.package.add': 'Paket hinzufügen…',
  'fontOrigins.package.choose': 'Paket wählen',
  'fontOrigins.package.chooseFamily': 'Schrift wählen',
  'fontOrigins.package.family': 'Schrift',
  'fontOrigins.package.familyHelp': 'Die Schriften, die das Stylesheet des Pakets deklariert.',
  'fontOrigins.package.none': 'Noch keine Schriftpakete in diesem Projekt.',
  'fontOrigins.package.notInstalled': 'In package.json, aber noch nicht installiert',
  'fontOrigins.package.package': 'Paket',
  'fontOrigins.package.packageHelp':
    'Schriftpakete, die dein Projekt in package.json aufführt. Beim Build der Website liest Astro die Schriftdateien aus dem Paket.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Evtl. nicht unterstützt',
  'fontOrigins.support.missing': '{name} ist nicht in dieser Schrift enthalten und hat daher keine Wirkung.',
  'fontOrigins.support.remove': '{name} entfernen',
  'fontOrigins.support.unknown': 'Konnte nicht prüfen, was diese Schrift unterstützt.',
} as const satisfies CatalogOf<MessageKey>;
