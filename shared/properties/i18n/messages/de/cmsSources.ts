// German `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection} konnte nicht gelesen werden: {detail}',
  'cmsSources.backend.readOnly': '{collection} ist hier schreibgeschützt.',
  'cmsSources.kind.codeLoader': 'Per Code erstellt',
  'cmsSources.kind.connectedCms': 'Verbundenes CMS',
  'cmsSources.kind.contentCollection': 'Sammlung',
  'cmsSources.kind.csvFile': 'Tabellendatei (CSV)',
  'cmsSources.kind.dataFile': 'Datendatei',
  'cmsSources.kind.restApi': 'API (JSON-Link)',
  'cmsSources.kind.rssFeed': 'Blog- oder News-Feed (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet oder CSV-Link',
  'cmsSources.readOnly.builtByCode': 'Code in dieser Website erzeugt diese Zeilen, daher lassen sie sich hier nicht ändern.',
  'cmsSources.readOnly.differsFromBuild': 'Die Website liest diese Datei anders als Stacki. Das Bearbeiten ist aus, damit jede Zeile sicher bleibt.',
  'cmsSources.readOnly.label': 'Schreibgeschützt',
  'cmsSources.readOnly.parserFailed': 'Diese Datei konnte nicht gelesen werden: {detail}',
  'cmsSources.readOnly.refused': 'Diese Sammlung ist schreibgeschützt.',
  'cmsSources.readOnly.webSource': 'Diese Zeilen stammen aus dem Web. Sie lassen sich nur dort ändern, wo sie liegen.',
  'cmsSources.refresh.action': 'Aktualisieren',
  'cmsSources.refresh.done': 'Auf dem neuesten Stand.',
  'cmsSources.refresh.failed': 'Aktualisierung fehlgeschlagen. Die letzten Zeilen werden angezeigt.',
  'cmsSources.refresh.local': 'Diese Zeilen liegen in den Dateien der Website.',
  'cmsSources.refresh.never': 'Noch nicht abgerufen',
  'cmsSources.refresh.nothing': 'Nichts zu aktualisieren. Diese Zeilen liegen in den Dateien der Website.',
  'cmsSources.refresh.running': 'Wird aktualisiert…',
  'cmsSources.refresh.stale': 'Aktualisierung fehlgeschlagen. Daten von {time} werden angezeigt.',
  'cmsSources.refresh.updated': 'Aktualisiert {time}',
  'cmsSources.skipped': {
    one: '{count} Zeile hat keine ID oder keinen Slug oder wiederholt einen, daher lässt die Website sie aus.',
    other: '{count} Zeilen haben keine ID oder keinen Slug oder wiederholen einen, daher lässt die Website sie aus.',
  },
  'cmsSources.support.astroMissing': 'Zuerst die Pakete dieser Website installieren.',
  'cmsSources.support.needsAstro5': 'Benötigt Astro 5 oder neuer.',
} as const satisfies CatalogOf<MessageKey>;
