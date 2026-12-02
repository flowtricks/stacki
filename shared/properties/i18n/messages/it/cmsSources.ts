// Italian `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'Impossibile leggere {collection}: {detail}',
  'cmsSources.backend.readOnly': '{collection} qui è di sola lettura.',
  'cmsSources.kind.codeLoader': 'Creata dal codice',
  'cmsSources.kind.connectedCms': 'CMS collegato',
  'cmsSources.kind.contentCollection': 'Raccolta',
  'cmsSources.kind.csvFile': 'File foglio di calcolo (CSV)',
  'cmsSources.kind.dataFile': 'File di dati',
  'cmsSources.kind.restApi': 'API (link JSON)',
  'cmsSources.kind.rssFeed': 'Feed di blog o notizie (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet o link CSV',
  'cmsSources.readOnly.builtByCode': 'Queste righe sono create dal codice del sito, quindi qui non si possono modificare.',
  'cmsSources.readOnly.differsFromBuild': 'Il tuo sito legge questo file in modo diverso da Stacki, quindi la modifica è disattivata per proteggere ogni riga.',
  'cmsSources.readOnly.label': 'Sola lettura',
  'cmsSources.readOnly.parserFailed': 'Impossibile leggere questo file: {detail}',
  'cmsSources.readOnly.refused': 'Questa raccolta è di sola lettura.',
  'cmsSources.readOnly.webSource': 'Queste righe arrivano dal web. Modificale dove si trovano.',
  'cmsSources.refresh.action': 'Aggiorna',
  'cmsSources.refresh.done': 'Tutto aggiornato.',
  'cmsSources.refresh.failed': 'Aggiornamento non riuscito. Vengono mostrate le ultime righe.',
  'cmsSources.refresh.local': 'Queste righe sono nei file del tuo sito.',
  'cmsSources.refresh.never': 'Non ancora recuperate',
  'cmsSources.refresh.nothing': 'Niente da aggiornare. Queste righe sono nei file del tuo sito.',
  'cmsSources.refresh.running': 'Aggiornamento…',
  'cmsSources.refresh.stale': 'Aggiornamento non riuscito. Vengono mostrati i dati di {time}.',
  'cmsSources.refresh.updated': 'Aggiornato {time}',
  'cmsSources.skipped': {
    one: '{count} riga non ha un id o uno slug, oppure lo ripete, quindi il tuo sito la ignora.',
    other: '{count} righe non hanno un id o uno slug, oppure lo ripetono, quindi il tuo sito le ignora.',
  },
  'cmsSources.support.astroMissing': 'Prima installa i pacchetti di questo sito.',
  'cmsSources.support.needsAstro5': 'Richiede Astro 5 o successivo.',
} as const satisfies CatalogOf<MessageKey>;
