// Italian `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Mostra i suoi font',
  'fontOrigins.adobe.notFound': 'Adobe Fonts non ha un progetto web pubblicato con questo ID. Controlla l’ID e pubblica il progetto su fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID del progetto web',
  'fontOrigins.adobe.projectHelp':
    'Su fonts.adobe.com apri I miei Adobe Fonts, poi Progetti web. L’ID è il codice breve mostrato accanto al progetto. Non è una password: ogni pagina che usa il progetto lo mostra. Stacki non ti chiede mai la password di Adobe.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki non riesce a leggere questo provider, quindi lo lascia com’è. Cambialo nel codice.',
  'fontOrigins.draft.package': 'Scegli il pacchetto da cui proviene il font.',
  'fontOrigins.draft.project': 'Scrivi l’ID del tuo progetto web di Adobe Fonts.',
  'fontOrigins.freeCommercial': 'Gratuito per uso commerciale',
  'fontOrigins.fromProvider': 'Da {provider}',
  'fontOrigins.package.add': 'Aggiungi un pacchetto…',
  'fontOrigins.package.choose': 'Scegli un pacchetto',
  'fontOrigins.package.chooseFamily': 'Scegli un font',
  'fontOrigins.package.family': 'Font', // same
  'fontOrigins.package.familyHelp': 'I font dichiarati dal foglio di stile del pacchetto.',
  'fontOrigins.package.none': 'Ancora nessun pacchetto di font in questo progetto.',
  'fontOrigins.package.notInstalled': 'In package.json, non ancora installato',
  'fontOrigins.package.package': 'Pacchetto',
  'fontOrigins.package.packageHelp':
    'I pacchetti di font elencati nel package.json del progetto. Quando il sito viene compilato, Astro legge i file del font dal pacchetto.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Potrebbe non essere supportato',
  'fontOrigins.support.missing': '{name} non è in questo font, quindi non ha effetto.',
  'fontOrigins.support.remove': 'Rimuovi {name}',
  'fontOrigins.support.unknown': 'Impossibile verificare cosa supporta questo font.',
} as const satisfies CatalogOf<MessageKey>;
