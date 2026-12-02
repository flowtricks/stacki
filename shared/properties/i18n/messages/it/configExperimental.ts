// Italian `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Workspace di Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp':
    'Permette agli strumenti per sviluppatori di Chrome di salvare le modifiche direttamente nei file del progetto durante l’anteprima.',
  'configExperimental.clientPrerender': 'Prerenderizza le pagine collegate',
  'configExperimental.clientPrerenderHelp':
    'I browser compatibili caricano per intero in anticipo le pagine precaricate, così si aprono all’istante. Funziona con Prefetch.',
  'configExperimental.collectionStorage': 'File dell’archivio dei contenuti',
  'configExperimental.collectionStorage.chunked': 'Diviso in parti',
  'configExperimental.collectionStorage.single': 'Un solo file',
  'configExperimental.collectionStorageHelp':
    'Divide un archivio dei contenuti molto grande in file più piccoli, per gli host che limitano la dimensione dei file.',
  'configExperimental.contentIntellisense': 'Suggerimenti nell’editor dei contenuti',
  'configExperimental.contentIntellisenseHelp': 'Gli editor di codice suggeriscono i campi mentre scrivi file di contenuto come Markdown.',
  'configExperimental.incrementalBuild': 'Build incrementali',
  'configExperimental.incrementalBuildHelp': 'Salta le pagine i cui dati e codice non sono cambiati dall’ultima build.',
  'configExperimental.legacyCollections': 'Collezioni di contenuti precedenti',
  'configExperimental.legacyCollectionsHelp': 'Mantiene funzionanti le collezioni di contenuti scritte per Astro 4 mentre le migri.',
  'configExperimental.parallelPrerender': 'Build su più core',
  'configExperimental.parallelPrerenderHelp':
    'Costruisce le pagine su più core della CPU contemporaneamente. Più veloce per i siti grandi, ma usa più memoria.',
  'configExperimental.redirectPage': 'Pagina di reindirizzamento personalizzata',
  'configExperimental.redirectPageHelp': 'Usa il tuo src/pages/3xx.astro per le pagine create dai reindirizzamenti.',
  'configExperimental.svgOptimizer': 'Ottimizzatore SVG',
  'configExperimental.svgOptimizerHelp': 'Rende più piccoli i file SVG quando il sito viene costruito. Scritto come codice.',
} as const satisfies CatalogOf<MessageKey>;
