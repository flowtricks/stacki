// Dutch `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'Het pakket dat je site op zijn host draait. Het wordt ingesteld als je publiceert.',
  'configSite.buildAssets': 'Naam van de assetmap',
  'configSite.buildAssetsHelp': 'De map waar gebouwde stijlen en scripts in komen, zoals _astro. Wijzig dit alleen als je host een andere naam nodig heeft.',
  'configSite.buildConcurrency': 'Tegelijk gebouwde pagina’s',
  'configSite.buildConcurrencyHelp':
    'Hoeveel pagina’s naast elkaar worden gebouwd. Laat het op 1 staan, tenzij builds traag zijn en je computer geheugen over heeft.',
  'configSite.buildRedirects': 'Omleidingspagina’s bouwen',
  'configSite.buildRedirectsHelp': 'Maakt een kleine pagina per omleiding als de site wordt gebouwd. Zet het uit als je host omleidingen zelf afhandelt.',
  'configSite.cacheDir': 'Cachemap',
  'configSite.cacheDirHelp': 'Waar Astro bestanden tussen builds bewaart zodat de volgende sneller is.',
  'configSite.compressHtml': 'HTML comprimeren',
  'configSite.compressHtml.jsx': 'Spaties tussen woorden behouden',
  'configSite.compressHtmlHelp': 'Haalt overbodige spaties uit de HTML van je pagina’s zodat ze iets sneller laden.',
  'configSite.integrationsHelp': 'Add-ons die Astro uitbreiden, zoals de sitemap of React.',
  'configSite.outDir': 'Buildmap',
  'configSite.outDirHelp': 'Waar de gebouwde site wordt opgeslagen, zoals ./dist. Dit is wat gepubliceerd wordt.',
  'configSite.outputHelp': 'Of pagina’s vooraf worden gebouwd of pas bij een bezoek worden gemaakt. Dit wordt bepaald door hoe de site wordt gepubliceerd.',
  'configSite.prerenderConflict': 'Als twee pagina’s hetzelfde adres hebben',
  'configSite.prerenderConflict.error': 'De build stoppen',
  'configSite.prerenderConflict.ignore': 'Negeren',
  'configSite.prerenderConflict.warn': 'Waarschuwen en doorgaan',
  'configSite.prerenderConflictHelp': 'Wat er gebeurt als een gebouwde pagina en een op aanvraag gemaakte pagina hetzelfde adres hebben.',
  'configSite.publicDir': 'Openbare map',
  'configSite.publicDirHelp': 'Bestanden hierin worden ongewijzigd naar de site gekopieerd, zoals favicon.ico of robots.txt.',
  'configSite.redirectsHelp': 'Adressen die bezoekers doorsturen naar andere pagina’s.',
  'configSite.root': 'Projectmap',
  'configSite.rootHelp': 'De map die Astro als het project beschouwt. Stacki opent het project vanuit zijn eigen map.',
  'configSite.scopedStyleStrategy': 'Methode voor componentstijlen',
  'configSite.scopedStyleStrategy.attribute': 'Data-attributen',
  'configSite.scopedStyleStrategy.class': 'Klassenamen',
  'configSite.scopedStyleStrategy.where': 'Selectors met lage prioriteit',
  'configSite.scopedStyleStrategyHelp':
    'Hoe Astro de stijlen van een component tot die component beperkt. Wijzig dit alleen als stijlen elkaar onverwacht overschrijven.',
  'configSite.srcDir': 'Bronmap',
  'configSite.srcDirHelp': 'Waar je pagina’s, componenten en lay-outs staan, zoals ./src.',
} as const satisfies CatalogOf<MessageKey>;
