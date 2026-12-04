// Italian `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Mostra i suoi font',
  'fontProviders.adobe.notFound': 'Adobe Fonts non ha un progetto web pubblicato con questo ID. Controlla l’ID e pubblica il progetto su fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID del progetto web',
  'fontProviders.adobe.projectHelp':
    'Su fonts.adobe.com apri I miei Adobe Fonts, poi Progetti web. L’ID è il codice breve mostrato accanto al progetto. Non è una password: ogni pagina che usa il progetto lo mostra. Stacki non ti chiede mai la password di Adobe.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki non riesce a leggere questo provider, quindi lo lascia com’è. Cambialo nel codice.',
  'fontProviders.draft.package': 'Scegli il pacchetto da cui proviene il font.',
  'fontProviders.draft.project': 'Scrivi l’ID del tuo progetto web di Adobe Fonts.',
  'fontProviders.freeCommercial': 'Gratuito per uso commerciale',
  'fontProviders.fromProvider': 'Da {provider}',
  'fontProviders.package.add': 'Aggiungi un pacchetto…',
  'fontProviders.package.choose': 'Scegli un pacchetto',
  'fontProviders.package.chooseFamily': 'Scegli un font',
  'fontProviders.package.family': 'Font', // same
  'fontProviders.package.familyHelp': 'I font dichiarati dal foglio di stile del pacchetto.',
  'fontProviders.package.none': 'Ancora nessun pacchetto di font in questo progetto.',
  'fontProviders.package.notInstalled': 'In package.json, non ancora installato',
  'fontProviders.package.package': 'Pacchetto',
  'fontProviders.package.packageHelp':
    'I pacchetti di font elencati nel package.json del progetto. Quando il sito viene compilato, Astro legge i file del font dal pacchetto.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Potrebbe non essere supportato',
  'fontProviders.support.missing': '{name} non è in questo font, quindi non ha effetto.',
  'fontProviders.support.remove': 'Rimuovi {name}',
  'fontProviders.support.unknown': 'Impossibile verificare cosa supporta questo font.',
} as const satisfies CatalogOf<MessageKey>;
