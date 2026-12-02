// English `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh): the source of
// truth for every key beginning `cmsSources.` (docs/i18n.md). Alphabetical. The other locales hold exactly these keys.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection} couldn’t be read: {detail}',
  'cmsSources.backend.readOnly': '{collection} is read-only here.',
  'cmsSources.kind.codeLoader': 'Built by code',
  'cmsSources.kind.connectedCms': 'Connected CMS',
  'cmsSources.kind.contentCollection': 'Collection',
  'cmsSources.kind.csvFile': 'Spreadsheet file (CSV)',
  'cmsSources.kind.dataFile': 'Data file',
  'cmsSources.kind.restApi': 'API (JSON link)',
  'cmsSources.kind.rssFeed': 'Blog or news feed (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet or CSV link',
  'cmsSources.readOnly.builtByCode': 'Code in this site builds these rows, so they can’t be changed here.',
  'cmsSources.readOnly.differsFromBuild': 'Your site reads this file differently from Stacki, so editing is off to keep every row safe.',
  'cmsSources.readOnly.label': 'Read-only',
  'cmsSources.readOnly.parserFailed': 'This file couldn’t be read: {detail}',
  'cmsSources.readOnly.refused': 'This collection is read-only.',
  'cmsSources.readOnly.webSource': 'These rows come from the web. Change them where they live.',
  'cmsSources.refresh.action': 'Refresh',
  'cmsSources.refresh.done': 'Up to date.',
  'cmsSources.refresh.failed': 'Couldn’t update. Showing the last rows.',
  'cmsSources.refresh.local': 'These rows are in your site’s files.',
  'cmsSources.refresh.never': 'Not fetched yet',
  'cmsSources.refresh.nothing': 'Nothing to refresh. These rows are in your site’s files.',
  'cmsSources.refresh.running': 'Refreshing…',
  'cmsSources.refresh.stale': 'Couldn’t update. Showing data from {time}.',
  'cmsSources.refresh.updated': 'Updated {time}',
  'cmsSources.skipped': {
    one: '{count} row has no id or slug, or repeats one, so your site leaves it out.',
    other: '{count} rows have no id or slug, or repeat one, so your site leaves them out.',
  },
  'cmsSources.support.astroMissing': 'Install this site’s packages first.',
  'cmsSources.support.needsAstro5': 'Needs Astro 5 or later.',
} as const satisfies CatalogOf<`cmsSources.${string}`>;

export type MessageKey = keyof typeof messages;
