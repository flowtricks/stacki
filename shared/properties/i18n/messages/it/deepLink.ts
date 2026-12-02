// Italian `deepLink` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/deepLink';

export const messages = {
  'deepLink.copy.done': 'Link di apertura copiato',
  'deepLink.copy.failed': 'Stacki non è riuscito a copiare il link di apertura.',
  'deepLink.copy.menu': 'Copia link di apertura',
  'deepLink.copy.none': 'Questo progetto non è collegato a GitHub o a un altro host, quindi non ha ancora un link di apertura.',
  'deepLink.dialog.branch': 'Branch', // same
  'deepLink.dialog.destination': 'Salvato in',
  'deepLink.dialog.download.body': 'Stacki scaricherà questo progetto in {destination} e lo aprirà.',
  'deepLink.dialog.download.title': 'Aprire {project} da {source}?',
  'deepLink.dialog.downloading': 'Download in corso…',
  'deepLink.dialog.existing.body': 'Hai già questo progetto in {path}. Non verrà scaricato nulla.',
  'deepLink.dialog.existing.confirm': 'Apri il progetto che hai già',
  'deepLink.dialog.existing.title': 'Aprire {project} da {source}?',
  'deepLink.dialog.folder.body': 'Stacki aprirà il progetto in {path}.',
  'deepLink.dialog.folder.title': 'Aprire {project}?',
  'deepLink.dialog.open': 'Apri',
  'deepLink.dialog.subfolder': 'Cartella del sito',
  'deepLink.dialog.trust':
    'Un link ha chiesto a Stacki di aprire questo progetto. Aprire un progetto avvia il suo sito su questo computer ed esegue il codice del progetto stesso, quindi apri solo progetti di cui ti fidi.',
  'deepLink.failure.accessDenied': 'Stacki non è riuscito a scaricare questo progetto. Controlla di avere accesso, poi apri di nuovo il link.',
  'deepLink.failure.branchMissing': 'Questo progetto non ha nessun branch con il nome indicato nel link.',
  'deepLink.failure.destinationTaken': 'Mentre Stacki si preparava è comparsa una cartella con il nome di questo progetto. Apri di nuovo il link.',
  'deepLink.failure.downloadFailed': 'Stacki non è riuscito a scaricare questo progetto.',
  'deepLink.failure.gitMissing': 'Stacki ha bisogno di Git per scaricare i progetti. Installa Git, poi apri di nuovo il link.',
  'deepLink.failure.notProject': 'La cartella indicata in questo link non è un progetto che Stacki può aprire.',
  'deepLink.failure.offline':
    'Stacki non è riuscito a raggiungere il luogo in cui si trova questo progetto. Controlla la connessione, poi apri di nuovo il link.',
  'deepLink.failure.signIn': 'Accedi a GitHub',
  'deepLink.failure.signInNeeded': 'Stacki non è riuscito a scaricare questo progetto. Se è privato, accedi a GitHub, poi apri di nuovo il link.',
  'deepLink.failure.signedIn': 'Accesso a GitHub effettuato. Apri di nuovo il link per scaricare il progetto.',
  'deepLink.failure.subfolderMissing': 'Il progetto è stato scaricato, ma la cartella indicata nel link non c’è.',
  'deepLink.failure.timedOut': 'Il download ha richiesto troppo tempo ed è stato interrotto. Apri di nuovo il link per riprovare.',
  'deepLink.menu.title': 'Opzioni del progetto',
  'deepLink.notice.cooldown': 'Hai appena annullato questo link. Riprova tra un attimo.',
  'deepLink.notice.credentials': 'Questo link contiene una password o un token, quindi Stacki non lo userà.',
  'deepLink.notice.invalid': 'Stacki non può aprire questo link. Non è un link di apertura di Stacki.',
  'deepLink.notice.newerVersion': 'Questo link è stato creato per una versione più recente di Stacki. Aggiorna Stacki, poi aprilo di nuovo.',
  'deepLink.notice.noRoom': 'Stacki non ha trovato un nome di cartella libero in cui scaricare questo progetto.',
  'deepLink.notice.notProject': 'Non c’è nessun progetto Astro nella cartella di questo link.',
  'deepLink.notice.queued': 'Un altro link è in attesa. Stacki te lo chiederà subito dopo.',
  'deepLink.notice.remote': 'Stacki non può scaricare dall’indirizzo di questo link. I link possono usare solo indirizzi https o ssh.',
  'deepLink.notice.replaced': 'Un link più recente ha sostituito quello in attesa.',
  'deepLink.notice.tooLong': 'Questo link è troppo lungo perché Stacki possa aprirlo.',
  'deepLink.notice.unknownHost':
    'Stacki non apre progetti da {host}. I link possono aprire progetti da GitHub, GitLab, Bitbucket e dai luoghi da cui arrivano già i tuoi progetti.',
  'deepLink.notice.unknownPart': 'Questo link chiede qualcosa che questa versione di Stacki non conosce, quindi non è stato aperto.',
  'deepLink.page.missing': 'La pagina indicata nel link non è in questo progetto, quindi Stacki ha aperto la home page.',
} as const satisfies CatalogOf<MessageKey>;
