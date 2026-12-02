// Italian `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Richiesta di modulo o azione più grande',
  'configServer.actionBodySizeHelp':
    'Il massimo di dati, in byte, che un modulo o un’azione può inviare a una pagina creata su richiesta. Il valore predefinito è 1 MB.',
  'configServer.allowedDomains': 'Host di inoltro consentiti',
  'configServer.allowedDomainsHelp': 'Host che un proxy davanti al tuo sito può indicare quando inoltra le richieste. Scritti come codice.',
  'configServer.allowedHosts': 'Indirizzi di anteprima consentiti',
  'configServer.allowedHostsHelp': 'Altri nomi con cui si può aprire l’anteprima, come mysite.test. Serve quando un tunnel o un proxy inoltra verso di essa.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp':
    'Aggiunge una policy che dice ai browser quali script e stili possono essere eseguiti. Le policy dettagliate si scrivono come codice.',
  'configServer.envSchemaHelp': 'Le variabili d’ambiente che il tuo sito si aspetta, per nome. Tipi e valori restano nel codice e nei file .env.',
  'configServer.headers': 'Header dell’anteprima',
  'configServer.headersHelp': 'Header HTTP aggiuntivi che l’anteprima invia con ogni pagina. Scritti come codice.',
  'configServer.islandBodySize': 'Richiesta di server island più grande',
  'configServer.islandBodySizeHelp': 'Il massimo di dati, in byte, che una server island può restituire. Il valore predefinito è 1 MB.',
  'configServer.open': 'Apri una scheda del browser',
  'configServer.openHelp': 'Apre il browser quando parte il server di Astro. L’anteprima di Stacki non ne ha bisogno.',
  'configServer.toolbarPlacement': 'Posizione della barra degli strumenti',
  'configServer.toolbarPlacement.center': 'In basso al centro',
  'configServer.toolbarPlacement.left': 'In basso a sinistra',
  'configServer.toolbarPlacement.right': 'In basso a destra',
  'configServer.toolbarPlacementHelp': 'Dove si trova la barra degli strumenti di Astro nell’anteprima.',
  'configServer.validateSecrets': 'Controlla i segreti all’avvio',
  'configServer.validateSecretsHelp': 'Controlla che le variabili segrete siano presenti quando il sito parte, non solo quando una pagina le usa.',
} as const satisfies CatalogOf<MessageKey>;
