// French `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'Impossible de lire {collection} : {detail}',
  'cmsSources.backend.readOnly': '{collection} est en lecture seule ici.',
  'cmsSources.kind.codeLoader': 'Créée par du code',
  'cmsSources.kind.connectedCms': 'CMS connecté',
  'cmsSources.kind.contentCollection': 'Collection', // same
  'cmsSources.kind.csvFile': 'Fichier de tableur (CSV)',
  'cmsSources.kind.dataFile': 'Fichier de données',
  'cmsSources.kind.restApi': 'API (lien JSON)',
  'cmsSources.kind.rssFeed': 'Flux de blog ou d’actualités (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet ou lien CSV',
  'cmsSources.readOnly.builtByCode': 'Du code de ce site crée ces lignes, elles ne peuvent donc pas être modifiées ici.',
  'cmsSources.readOnly.differsFromBuild': 'Votre site lit ce fichier autrement que Stacki, la modification est donc désactivée pour protéger chaque ligne.',
  'cmsSources.readOnly.label': 'Lecture seule',
  'cmsSources.readOnly.parserFailed': 'Impossible de lire ce fichier : {detail}',
  'cmsSources.readOnly.refused': 'Cette collection est en lecture seule.',
  'cmsSources.readOnly.webSource': 'Ces lignes viennent du web. Modifiez-les là où elles se trouvent.',
  'cmsSources.refresh.action': 'Actualiser',
  'cmsSources.refresh.done': 'À jour.',
  'cmsSources.refresh.failed': 'Actualisation impossible. Les dernières lignes sont affichées.',
  'cmsSources.refresh.local': 'Ces lignes se trouvent dans les fichiers de votre site.',
  'cmsSources.refresh.never': 'Pas encore récupéré',
  'cmsSources.refresh.nothing': 'Rien à actualiser. Ces lignes se trouvent dans les fichiers de votre site.',
  'cmsSources.refresh.running': 'Actualisation…',
  'cmsSources.refresh.stale': 'Actualisation impossible. Les données de {time} sont affichées.',
  'cmsSources.refresh.updated': 'Actualisé {time}',
  'cmsSources.skipped': {
    one: '{count} ligne n’a pas d’id ni de slug, ou le répète, donc votre site l’ignore.',
    other: '{count} lignes n’ont pas d’id ni de slug, ou le répètent, donc votre site les ignore.',
  },
  'cmsSources.support.astroMissing': 'Installez d’abord les paquets de ce site.',
  'cmsSources.support.needsAstro5': 'Nécessite Astro 5 ou une version ultérieure.',
} as const satisfies CatalogOf<MessageKey>;
