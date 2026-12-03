// Italian `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Aggiungi il supporto Astro a Prettier',
  'formatting.action.format': 'Formatta',
  'formatting.action.formatWith': 'Formatta con {formatter}',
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
  'formatting.error.busy': 'Un’altra formattazione è ancora in corso. Riprova tra un attimo.',
  'formatting.error.failed': '{formatter} non è riuscito a formattare questo codice.',
  'formatting.error.failedDetail': '{formatter} non è riuscito a formattare questo codice: {detail}',
  'formatting.error.nodeMissing': 'Node.js non è stato trovato, quindi il formattatore non ha potuto avviarsi.',
  'formatting.error.outputInvalid': '{formatter} ha risposto con qualcosa che non è codice, quindi non è cambiato nulla.',
  'formatting.error.outputTooLarge': '{formatter} ha risposto con più testo di quanto Stacki accetti, quindi non è cambiato nulla.',
  'formatting.error.timeout': '{formatter} ha impiegato più di 10 secondi ed è stato fermato.',
  'formatting.formatterFallback': 'Il formattatore',
  'formatting.reason.astroSupport': 'Prettier ha bisogno del suo plugin Astro per formattare i file .astro.',
  'formatting.reason.failedInfo': 'Stacki non è riuscito a leggere il formattatore di questo progetto.',
  'formatting.reason.noProject': 'Apri un progetto per formattarne il codice.',
  'formatting.reason.nothing': 'Questo progetto non ha un formattatore. Scegline uno in Impostazioni > Impostazioni dell’editor.',
  'formatting.reason.notInstalled': '{formatter} non è installato in questo progetto. Installalo, poi riprova.',
  'formatting.reason.other': 'Questo progetto si formatta con {formatter}, che Stacki non può ancora eseguire.',
  'formatting.reason.reading': 'Controllo del formattatore di questo progetto…',
  'formatting.reason.setting': 'La formattazione è disattivata per questo progetto in Impostazioni > Impostazioni dell’editor.',
  'formatting.reason.unhosted': 'La formattazione viene eseguita nell’app Stacki, con il formattatore del progetto.',
  'formatting.reason.unsupported': '{formatter} non formatta i file {extension}.',
  'formatting.reason.unsupportedFile': '{formatter} non formatta questo codice.',
  'formatting.settings.formatOnSave.info':
    'Formatta un file nell’editor dei file a ogni salvataggio. Se la formattazione fallisce, il file viene salvato come digitato.',
  'formatting.settings.formatOnSave.label': 'Formatta al salvataggio',
  'formatting.settings.formatter.info':
    'Formatta il codice con il formattatore installato in questo progetto, usando le sue impostazioni. Scorciatoia: {shortcut}.',
  'formatting.settings.formatter.label': 'Formattatore',
  'formatting.settings.noProject': 'Apri un progetto per scegliere il suo formattatore.',
  'formatting.settings.saveFailed': 'Stacki non è riuscito a salvare l’impostazione del formattatore.',
  'formatting.settings.unreadable':
    'L’impostazione del formattatore del progetto non è stata letta, quindi sono in uso i valori predefiniti. Una modifica qui la sostituisce.',
} as const satisfies CatalogOf<MessageKey>;
