// Italian `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Questo non è un indirizzo web completo. Controlla il link e incollalo di nuovo.',
  'safeFetch.badContentType.other': 'Quel link non ha restituito il tipo di dati che Stacki si aspettava.',
  'safeFetch.badContentType.webPage': 'Quel link apre una pagina web, non un file di dati.',
  'safeFetch.badHeader': 'Una chiave di questo link contiene caratteri che non possono essere inviati. Controlla il suo valore nelle Impostazioni.',
  'safeFetch.badRedirect': 'Quel link porta Stacki in un posto che non seguirà. Usa invece l’indirizzo finale.',
  'safeFetch.badResponse': 'Quel sito web ha inviato una risposta che Stacki non è riuscito a leggere.',
  'safeFetch.blockedAddress': 'Quel link punta a questo computer o a una rete privata, quindi Stacki non lo aprirà.',
  'safeFetch.blockedPort': 'Stacki apre solo link sulla porta sicura standard o su una porta superiore a 1023.',
  'safeFetch.blockedScheme': 'Stacki apre solo link sicuri che iniziano con https://.',
  'safeFetch.busy': 'Stacki sta recuperando molte cose insieme. Riprova tra un attimo.',
  'safeFetch.connectFailure': 'Impossibile raggiungere quel sito web. Controlla il link e che questo computer sia online.',
  'safeFetch.credentialsInAddress': 'Rimuovi nome utente e password dal link. Invia invece una chiave come header.',
  'safeFetch.dnsFailure': 'Stacki non è riuscito a trovare quel sito web. Controlla che il link non abbia errori di battitura.',
  'safeFetch.httpStatus': 'Quel sito web ha risposto con un errore ({status}).',
  'safeFetch.rateLimited': 'Stacki ha interrogato quel sito web troppe volte. Riprova tra un attimo.',
  'safeFetch.timeout': 'Quel sito web non ha risposto entro {seconds} secondi.',
  'safeFetch.tlsFailure': 'Non è stato possibile verificare il certificato di sicurezza di quel sito web, quindi Stacki non lo ha aperto.',
  'safeFetch.tooLarge': 'Quella risposta è più grande di {size}, più di quanto Stacki legga.',
  'safeFetch.tooManyRedirects': 'Quel link reindirizza troppe volte.',
} as const satisfies CatalogOf<MessageKey>;
