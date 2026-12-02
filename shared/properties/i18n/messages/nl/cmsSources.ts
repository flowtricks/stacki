// Dutch `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection} kon niet worden gelezen: {detail}',
  'cmsSources.backend.readOnly': '{collection} is hier alleen-lezen.',
  'cmsSources.kind.codeLoader': 'Door code gemaakt',
  'cmsSources.kind.connectedCms': 'Gekoppeld CMS',
  'cmsSources.kind.contentCollection': 'Collectie',
  'cmsSources.kind.csvFile': 'Spreadsheetbestand (CSV)',
  'cmsSources.kind.dataFile': 'Gegevensbestand',
  'cmsSources.kind.restApi': 'API (JSON-link)',
  'cmsSources.kind.rssFeed': 'Blog- of nieuwsfeed (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet of CSV-link',
  'cmsSources.readOnly.builtByCode': 'Code in deze site maakt deze rijen, dus je kunt ze hier niet wijzigen.',
  'cmsSources.readOnly.differsFromBuild': 'Je site leest dit bestand anders dan Stacki, dus bewerken staat uit om elke rij veilig te houden.',
  'cmsSources.readOnly.label': 'Alleen-lezen',
  'cmsSources.readOnly.parserFailed': 'Dit bestand kon niet worden gelezen: {detail}',
  'cmsSources.readOnly.refused': 'Deze collectie is alleen-lezen.',
  'cmsSources.readOnly.webSource': 'Deze rijen komen van het web. Wijzig ze op de plek waar ze staan.',
  'cmsSources.refresh.action': 'Vernieuwen',
  'cmsSources.refresh.done': 'Bijgewerkt.',
  'cmsSources.refresh.failed': 'Bijwerken is niet gelukt. De laatste rijen worden getoond.',
  'cmsSources.refresh.local': 'Deze rijen staan in de bestanden van je site.',
  'cmsSources.refresh.never': 'Nog niet opgehaald',
  'cmsSources.refresh.nothing': 'Niets om te vernieuwen. Deze rijen staan in de bestanden van je site.',
  'cmsSources.refresh.running': 'Vernieuwen…',
  'cmsSources.refresh.stale': 'Bijwerken is niet gelukt. Gegevens van {time} worden getoond.',
  'cmsSources.refresh.updated': 'Bijgewerkt {time}',
  'cmsSources.skipped': {
    one: '{count} rij heeft geen id of slug, of herhaalt er een, dus je site laat die weg.',
    other: '{count} rijen hebben geen id of slug, of herhalen er een, dus je site laat die weg.',
  },
  'cmsSources.support.astroMissing': 'Installeer eerst de pakketten van deze site.',
  'cmsSources.support.needsAstro5': 'Vereist Astro 5 of nieuwer.',
} as const satisfies CatalogOf<MessageKey>;
