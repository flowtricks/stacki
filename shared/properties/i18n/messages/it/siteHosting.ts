// Italian `siteHosting` strings (Settings > Site, the Hosting rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteHosting';

export const messages = {
  'siteHosting.adapter.fromHost': 'Dove pubblichi',
  'siteHosting.adapterOther': 'Questo adattatore non è tra quelli che Stacki installa, quindi viene lasciato com’è scritto. Modificalo nel codice.',
  'siteHosting.done.adapter': 'Adattatore di hosting impostato su {adapter}.',
  'siteHosting.done.adapterServer': '{adapter} aggiunto. Ora le pagine vengono create a ogni visita, salvo diversa indicazione.',
  'siteHosting.done.mode': 'Modalità di hosting impostata su {mode}.',
  'siteHosting.done.noAdapter': 'Adattatore di hosting rimosso.',
  'siteHosting.error.adapterOther': 'L’adattatore di questo sito non è tra quelli che Stacki installa. Modificalo nel codice.',
  'siteHosting.error.changed': 'astro.config è cambiato da questa revisione. Scegli di nuovo per vedere l’ultima versione.',
  'siteHosting.error.configCode': '{file} è scritto in un modo che Stacki non può modificare in sicurezza. Modifica l’hosting nel codice.',
  'siteHosting.error.install': 'Non è stato possibile installare il pacchetto {package}, quindi non è cambiato nulla.',
  'siteHosting.error.noConfig': 'Questo sito non ha nessun file astro.config da modificare.',
  'siteHosting.error.remove': 'Non è stato possibile rimuovere il pacchetto {package}, quindi è ancora installato. Rimuovilo in Pacchetti.',
  'siteHosting.error.unchanged': 'Il sito è già impostato così.',
  'siteHosting.error.undo': 'Non è stato possibile annullare quella modifica all’hosting. astro.config potrebbe essere cambiato nel frattempo.',
  'siteHosting.error.write': 'Non è stato possibile scrivere astro.config, quindi è rimasto invariato.',
  'siteHosting.impact.needsPaths': 'Queste pagine hanno bisogno di un elenco dei loro indirizzi (getStaticPaths) prima di poter essere create una volta:',
  'siteHosting.impact.serverStays': 'Queste pagine continuano a essere create a ogni visita, cosa che funziona solo finché il sito ha un adattatore:',
  'siteHosting.impact.serverStops': 'Queste pagine vengono create a ogni visita e smetteranno di funzionare senza un adattatore:',
  'siteHosting.impact.toServer': 'Queste pagine verranno create a ogni visita:',
  'siteHosting.impact.toStatic': 'Queste pagine verranno create una volta:',
  'siteHosting.review.install': 'Installa il pacchetto {package}.',
  'siteHosting.review.remove': 'Rimuovi anche il pacchetto {package}',
  'siteHosting.review.removeHelp':
    'Resta installato a meno che tu non attivi questa opzione, nel caso lo usi altro codice. Puoi rimuoverlo più tardi in Pacchetti.',
  'siteHosting.review.undo': 'Annulla rimette a posto astro.config.',
  'siteHosting.review.undoInstalled': 'Annulla rimette a posto astro.config. Il pacchetto resta installato.',
  'siteHosting.review.undoRemoved': 'Annulla rimette a posto astro.config, ma non il pacchetto rimosso: aggiungilo di nuovo in Pacchetti.',
  'siteHosting.unavailable': 'L’hosting si modifica in Stacki Desktop.',
  'siteHosting.undo.adapter': 'Cambia adattatore di hosting',
  'siteHosting.undo.mode': 'Cambia modalità di hosting',
} as const satisfies CatalogOf<MessageKey>;
