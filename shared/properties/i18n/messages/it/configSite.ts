// Italian `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'Il pacchetto che esegue il tuo sito sul suo host. Viene configurato quando pubblichi.',
  'configSite.buildAssets': 'Nome della cartella delle risorse',
  'configSite.buildAssetsHelp': 'La cartella dove vanno gli stili e gli script costruiti, come _astro. Cambiala solo se il tuo host richiede un altro nome.',
  'configSite.buildConcurrency': 'Pagine costruite insieme',
  'configSite.buildConcurrencyHelp':
    'Quante pagine vengono costruite in parallelo. Lascia 1 a meno che le build siano lente e il tuo computer abbia memoria da vendere.',
  'configSite.buildRedirects': 'Costruisci pagine di reindirizzamento',
  'configSite.buildRedirectsHelp':
    'Crea una piccola pagina per ogni reindirizzamento quando il sito viene costruito. Disattivalo se il tuo host gestisce da sé i reindirizzamenti.',
  'configSite.cacheDir': 'Cartella della cache',
  'configSite.cacheDirHelp': 'Dove Astro conserva i file tra una build e l’altra per rendere più veloce la successiva.',
  'configSite.compressHtml': 'Comprimi l’HTML',
  'configSite.compressHtml.jsx': 'Mantieni gli spazi tra le parole',
  'configSite.compressHtmlHelp': 'Rimuove gli spazi in più dall’HTML delle tue pagine così si caricano un po’ più in fretta.',
  'configSite.integrationsHelp': 'Componenti aggiuntivi che estendono Astro, come la sitemap o React.',
  'configSite.outDir': 'Cartella di build',
  'configSite.outDirHelp': 'Dove viene salvato il sito costruito, come ./dist. È ciò che viene pubblicato.',
  'configSite.outputHelp': 'Se le pagine sono costruite in anticipo o create alla visita. È deciso da come viene pubblicato il sito.',
  'configSite.prerenderConflict': 'Quando due pagine hanno lo stesso indirizzo',
  'configSite.prerenderConflict.error': 'Ferma la build',
  'configSite.prerenderConflict.ignore': 'Ignora',
  'configSite.prerenderConflict.warn': 'Avvisa e continua',
  'configSite.prerenderConflictHelp': 'Cosa succede quando una pagina costruita e una creata su richiesta hanno lo stesso indirizzo.',
  'configSite.publicDir': 'Cartella pubblica',
  'configSite.publicDirHelp': 'I file qui vengono copiati nel sito così come sono, come favicon.ico o robots.txt.',
  'configSite.redirectsHelp': 'Indirizzi che mandano i visitatori ad altre pagine.',
  'configSite.root': 'Cartella del progetto',
  'configSite.rootHelp': 'La cartella che Astro tratta come progetto. Stacki apre il progetto dalla sua cartella.',
  'configSite.scopedStyleStrategy': 'Metodo degli stili dei componenti',
  'configSite.scopedStyleStrategy.attribute': 'Attributi dati',
  'configSite.scopedStyleStrategy.class': 'Nomi di classe',
  'configSite.scopedStyleStrategy.where': 'Selettori a bassa priorità',
  'configSite.scopedStyleStrategyHelp':
    'Come Astro limita gli stili di un componente a quel componente. Cambialo solo se gli stili si sovrascrivono in modo inatteso.',
  'configSite.srcDir': 'Cartella sorgente',
  'configSite.srcDirHelp': 'Dove si trovano le tue pagine, i componenti e i layout, come ./src.',
} as const satisfies CatalogOf<MessageKey>;
