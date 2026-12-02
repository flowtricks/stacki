// Italian `cmsSheet` strings. Held to English’s keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'I fogli vengono recuperati in Stacki Desktop. Apri lì questo sito per aggiungerne o aggiornarne uno.',
  'cmsSheet.link.credentials': 'Rimuovi nome utente e password dal link. Qui funzionano solo link pubblici.',
  'cmsSheet.link.empty': 'Incolla un link a un foglio Google o a un file CSV.',
  'cmsSheet.link.lookalike': 'Quell’indirizzo somiglia soltanto a Google Sheets. Copia il link da Condividi in Google Sheets.',
  'cmsSheet.link.notALink': 'Questo non è un indirizzo web completo. Controlla il link e incollalo di nuovo.',
  'cmsSheet.link.notASheet': 'È un link di Google, ma non a un foglio. Apri il foglio e copia il suo link.',
  'cmsSheet.link.notHttps': 'Qui funzionano solo link con https://.',
  'cmsSheet.link.privateAddress': 'Quel link punta a questo computer o a una rete privata. Qui funzionano solo link pubblici.',
  'cmsSheet.link.tooLong': 'Quel link è troppo lungo. Copialo di nuovo da Condividi in Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki non riconosce questo link di Google Sheets. Copialo da Condividi in Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} non è ancora stata recuperata su questo computer. Usa Aggiorna.',
  'cmsSheet.menu.label': 'Opzioni del foglio',
  'cmsSheet.menu.openGoogle': 'Apri in Google Sheets',
  'cmsSheet.menu.openLink': 'Apri link',
  'cmsSheet.menu.replace': 'Sostituisci link…',
  'cmsSheet.notASheet': '{collection} non è una fonte di tipo foglio aggiunta da Stacki.',
  'cmsSheet.problem.movedAway': 'Quel link porta Stacki su un altro sito, e Stacki non lo segue.',
  'cmsSheet.problem.notFound': 'Google Sheets non trova questo foglio. Controlla il link.',
  'cmsSheet.problem.notShared': 'Questo foglio non è condiviso. Impostalo su “Chiunque abbia il link” (lettore).',
  'cmsSheet.problem.webPage': 'Quel link apre una pagina web, non un file CSV.',
  'cmsSheet.refresh.desktopTip': 'Aggiorna questo foglio in Stacki Desktop. Viene mostrata la copia salvata nel tuo sito.',
  'cmsSheet.refresh.staleTag': 'Non aggiornato',
  'cmsSheet.refresh.wait': 'Aggiornato un attimo fa. Riprova tra {seconds} s.',
  'cmsSheet.refusal.addresses':
    'Alcune righe di questo foglio non hanno un indirizzo di pagina, o ne condividono uno. Correggile nel foglio, poi caricalo di nuovo.',
  'cmsSheet.refusal.columnsChanged': 'Le colonne di questo foglio non corrispondono. Caricalo di nuovo, oppure usa un foglio con le stesse colonne.',
  'cmsSheet.refusal.unreadable': 'Non è stato possibile leggere questo foglio come tabella.',
  'cmsSheet.replace.confirm': 'Sostituisci link',
  'cmsSheet.replace.tip': 'Il nuovo link deve avere le stesse colonne, così le tue pagine continuano a mostrare i valori giusti.',
  'cmsSheet.replace.title': 'Sostituisci il link di {collection}',
  'cmsSheet.settings.columnsInSheet': 'Le colonne di questa collezione arrivano dal foglio. Modificale lì, poi aggiorna.',
  'cmsSheet.step.csvLink': 'File CSV su {host}',
  'cmsSheet.step.firstTab': 'Prima scheda',
  'cmsSheet.step.googleSheet': 'Foglio Google',
  'cmsSheet.step.link': 'Link', // same
  'cmsSheet.step.linkPlaceholder': 'Incolla un link di Google Sheets o CSV',
  'cmsSheet.step.linkTip':
    'Condividi il foglio con “Chiunque abbia il link” (lettore), oppure pubblicalo sul web, poi incolla il suo link. Funziona anche qualsiasi link CSV pubblico. Solo dati pubblici: niente accesso, niente chiavi.',
  'cmsSheet.step.load': 'Carica',
  'cmsSheet.step.loadAgain': 'Carica di nuovo',
  'cmsSheet.step.publishedSheet': 'Foglio Google pubblicato',
  'cmsSheet.step.snapshot': 'Salva una copia nel progetto',
  'cmsSheet.step.snapshotTip':
    'Conserva le righe in {file}, così il tuo sito si compila anche quando il foglio non è raggiungibile. Stacki aggiorna la copia a ogni aggiornamento.',
  'cmsSheet.step.tab': 'Scheda {tab}',
  'cmsSheet.step.tabTip': 'Per usare un’altra scheda, aprila in Google Sheets e copia di nuovo il link.',
  'cmsSheet.undo.replace': 'Sostituisci link del foglio',
} as const satisfies CatalogOf<MessageKey>;
