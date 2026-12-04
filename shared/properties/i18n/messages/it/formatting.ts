// Italian `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Aggiungi il supporto Astro a Prettier',
  'formatting.astro.added': 'Ora Prettier formatta i file .astro.',
  'formatting.astro.adding': 'Aggiunta del supporto Astro a Prettier…',
  'formatting.astro.copy': 'Copia righe',
  'formatting.astro.failed': 'Stacki non è riuscito ad aggiungere il supporto Astro a Prettier.',
  'formatting.astro.failedDetail': 'Stacki non è riuscito ad aggiungere il supporto Astro a Prettier: {detail}',
  'formatting.astro.manualBody':
    'Questa configurazione di Prettier è scritta come codice, quindi Stacki la lascia a te. Aggiungi queste righe, poi formatta di nuovo.',
  'formatting.astro.manualTitle': 'Aggiungi queste righe a {file}',
  'formatting.choice.none': 'Nessun formattatore',
  'formatting.choice.notInstalled': 'Non installato in questo progetto',
  'formatting.choice.project': 'Da questo progetto',
  'formatting.choice.projectDetected': 'Da questo progetto ({formatter})',
  'formatting.choice.projectNothing': 'Da questo progetto (nessuno trovato)',
  'formatting.create.label': 'Formattatore',
  'formatting.formatterFallback': 'Il formattatore',
  'formatting.reason.astroSupport': 'Prettier ha bisogno del suo plugin Astro per formattare i file .astro.',
  'formatting.reason.notInstalled': '{formatter} non è installato in questo progetto. Installalo, poi riprova.',
  'formatting.reason.other': 'Questo progetto si formatta con {formatter}, che Stacki non può ancora eseguire.',
  'formatting.reason.setting': 'La formattazione è disattivata per questo progetto in Impostazioni > Impostazioni dell’editor.',
  'formatting.settings.formatter.info':
    'Formatta il codice con il formattatore installato in questo progetto, usando le sue impostazioni. Scorciatoia: {shortcut}.',
  'formatting.settings.formatter.label': 'Formattatore',
  'formatting.settings.saveFailed': 'Stacki non è riuscito a salvare l’impostazione del formattatore.',
  'formatting.settings.unreadable':
    'L’impostazione del formattatore del progetto non è stata letta, quindi sono in uso i valori predefiniti. Una modifica qui la sostituisce.',
} as const satisfies CatalogOf<MessageKey>;
