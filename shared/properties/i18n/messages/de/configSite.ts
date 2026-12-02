// German `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'Das Paket, das deine Site bei ihrem Host ausführt. Es wird beim Veröffentlichen eingerichtet.',
  'configSite.buildAssets': 'Name des Asset-Ordners',
  'configSite.buildAssetsHelp': 'Der Ordner für gebaute Styles und Skripte, etwa _astro. Ändere ihn nur, wenn dein Host einen anderen Namen verlangt.',
  'configSite.buildConcurrency': 'Gleichzeitig gebaute Seiten',
  'configSite.buildConcurrencyHelp':
    'Wie viele Seiten nebeneinander gebaut werden. Lass es bei 1, es sei denn, Builds sind langsam und dein Computer hat Speicher übrig.',
  'configSite.buildRedirects': 'Weiterleitungsseiten bauen',
  'configSite.buildRedirectsHelp':
    'Erzeugt beim Bauen der Site eine kleine Seite pro Weiterleitung. Schalte es aus, wenn dein Host Weiterleitungen selbst beantwortet.',
  'configSite.cacheDir': 'Cache-Ordner',
  'configSite.cacheDirHelp': 'Wo Astro Dateien zwischen Builds aufbewahrt, damit der nächste schneller ist.',
  'configSite.compressHtml': 'HTML komprimieren',
  'configSite.compressHtml.jsx': 'Leerzeichen zwischen Wörtern behalten',
  'configSite.compressHtmlHelp': 'Entfernt überflüssige Leerzeichen aus dem HTML deiner Seiten, damit sie etwas schneller laden.',
  'configSite.integrationsHelp': 'Erweiterungen für Astro, etwa die Sitemap oder React.',
  'configSite.outDir': 'Build-Ordner',
  'configSite.outDirHelp': 'Wo die gebaute Site gespeichert wird, etwa ./dist. Das wird veröffentlicht.',
  'configSite.outputHelp': 'Ob Seiten im Voraus gebaut oder beim Aufruf erzeugt werden. Das richtet sich danach, wie die Site veröffentlicht wird.',
  'configSite.prerenderConflict': 'Wenn zwei Seiten dieselbe Adresse haben',
  'configSite.prerenderConflict.error': 'Build stoppen',
  'configSite.prerenderConflict.ignore': 'Ignorieren',
  'configSite.prerenderConflict.warn': 'Warnen und weitermachen',
  'configSite.prerenderConflictHelp': 'Was passiert, wenn eine gebaute Seite und eine auf Anfrage erzeugte Seite dieselbe Adresse haben.',
  'configSite.publicDir': 'Öffentlicher Ordner',
  'configSite.publicDirHelp': 'Dateien hier werden unverändert in die Site kopiert, etwa favicon.ico oder robots.txt.',
  'configSite.redirectsHelp': 'Adressen, die Besucher auf andere Seiten weiterschicken.',
  'configSite.root': 'Projektordner',
  'configSite.rootHelp': 'Der Ordner, den Astro als Projekt behandelt. Stacki öffnet das Projekt aus seinem eigenen Ordner.',
  'configSite.scopedStyleStrategy': 'Methode für Komponenten-Styles',
  'configSite.scopedStyleStrategy.attribute': 'Data-Attribute',
  'configSite.scopedStyleStrategy.class': 'Klassennamen',
  'configSite.scopedStyleStrategy.where': 'Selektoren mit niedriger Priorität',
  'configSite.scopedStyleStrategyHelp':
    'Wie Astro die Styles einer Komponente auf diese Komponente beschränkt. Ändere es nur, wenn sich Styles unerwartet überschreiben.',
  'configSite.srcDir': 'Quellordner',
  'configSite.srcDirHelp': 'Wo deine Seiten, Komponenten und Layouts liegen, etwa ./src.',
} as const satisfies CatalogOf<MessageKey>;
