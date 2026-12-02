// Dutch `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools-werkruimte',
  'configExperimental.chromeDevtoolsHelp': 'Laat de ontwikkelaarstools van Chrome wijzigingen tijdens het voorbeeld direct in je projectbestanden opslaan.',
  'configExperimental.clientPrerender': 'Gelinkte pagina’s vooraf renderen',
  'configExperimental.clientPrerenderHelp': 'Ondersteunde browsers laden geprefetchte pagina’s vooraf helemaal, zodat ze direct openen. Werkt met Prefetch.',
  'configExperimental.collectionStorage': 'Bestanden van de inhoudsopslag',
  'configExperimental.collectionStorage.chunked': 'In delen gesplitst',
  'configExperimental.collectionStorage.single': 'Eén bestand',
  'configExperimental.collectionStorageHelp': 'Splitst een heel grote inhoudsopslag in kleinere bestanden, voor hosts die de bestandsgrootte beperken.',
  'configExperimental.contentIntellisense': 'Hints in de inhoudseditor',
  'configExperimental.contentIntellisenseHelp': 'Code-editors stellen velden voor terwijl je inhoudsbestanden zoals Markdown schrijft.',
  'configExperimental.incrementalBuild': 'Incrementele builds',
  'configExperimental.incrementalBuildHelp': 'Slaat pagina’s over waarvan de gegevens en code sinds de vorige build niet zijn veranderd.',
  'configExperimental.legacyCollections': 'Oudere inhoudscollecties',
  'configExperimental.legacyCollectionsHelp': 'Houdt inhoudscollecties die voor Astro 4 zijn geschreven werkend terwijl je ze overzet.',
  'configExperimental.parallelPrerender': 'Bouwen op meerdere kernen',
  'configExperimental.parallelPrerenderHelp': 'Bouwt pagina’s tegelijk op meerdere CPU-kernen. Sneller voor grote sites, maar gebruikt meer geheugen.',
  'configExperimental.redirectPage': 'Eigen omleidingspagina',
  'configExperimental.redirectPageHelp': 'Gebruikt je eigen src/pages/3xx.astro voor de pagina’s die omleidingen maken.',
  'configExperimental.svgOptimizer': 'SVG-optimalisatie',
  'configExperimental.svgOptimizerHelp': 'Maakt SVG-bestanden kleiner wanneer de site wordt gebouwd. Als code geschreven.',
} as const satisfies CatalogOf<MessageKey>;
