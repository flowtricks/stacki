// German `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome-DevTools-Arbeitsbereich',
  'configExperimental.chromeDevtoolsHelp': 'Lässt die Entwicklertools von Chrome Änderungen während der Vorschau direkt in deinen Projektdateien speichern.',
  'configExperimental.clientPrerender': 'Verlinkte Seiten vorab rendern',
  'configExperimental.clientPrerenderHelp':
    'Unterstützte Browser laden vorab geladene Seiten schon im Voraus vollständig, sodass sie sofort öffnen. Funktioniert mit Prefetch.',
  'configExperimental.collectionStorage': 'Dateien des Inhaltsspeichers',
  'configExperimental.collectionStorage.chunked': 'In Teile aufgeteilt',
  'configExperimental.collectionStorage.single': 'Eine Datei',
  'configExperimental.collectionStorageHelp': 'Teilt einen sehr großen Inhaltsspeicher in kleinere Dateien auf, für Hosts mit Dateigrößenlimit.',
  'configExperimental.contentIntellisense': 'Hinweise im Inhaltseditor',
  'configExperimental.contentIntellisenseHelp': 'Code-Editoren schlagen Felder vor, während du Inhaltsdateien wie Markdown schreibst.',
  'configExperimental.incrementalBuild': 'Inkrementelle Builds',
  'configExperimental.incrementalBuildHelp': 'Überspringt Seiten, deren Daten und Code sich seit dem letzten Build nicht geändert haben.',
  'configExperimental.legacyCollections': 'Ältere Inhaltssammlungen',
  'configExperimental.legacyCollectionsHelp': 'Hält für Astro 4 geschriebene Inhaltssammlungen lauffähig, während du sie umstellst.',
  'configExperimental.parallelPrerender': 'Auf mehreren Kernen bauen',
  'configExperimental.parallelPrerenderHelp': 'Baut Seiten gleichzeitig auf mehreren CPU-Kernen. Schneller für große Sites, braucht aber mehr Arbeitsspeicher.',
  'configExperimental.redirectPage': 'Eigene Weiterleitungsseite',
  'configExperimental.redirectPageHelp': 'Nutzt deine eigene src/pages/3xx.astro für die Seiten, die Weiterleitungen erzeugen.',
  'configExperimental.svgOptimizer': 'SVG-Optimierer',
  'configExperimental.svgOptimizerHelp': 'Verkleinert SVG-Dateien beim Bauen der Site. Als Code geschrieben.',
} as const satisfies CatalogOf<MessageKey>;
