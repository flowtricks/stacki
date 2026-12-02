// French `settingsSource` strings (review changes and the code view in Settings > Site and Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Code de {file}',
  'settingsSource.readOnly': 'Lecture seule',
  'settingsSource.readOnlyHelp': 'Stacki ne peut pas enregistrer ce fichier sans risque pour l’instant, donc il est affiché en lecture.',
  'settingsSource.revert': 'Annuler les modifications',
  'settingsSource.review.added': 'Lignes ajoutées',
  'settingsSource.review.creates': 'Crée {file}',
  'settingsSource.review.edits': '{file}, à partir de la ligne {line}',
  'settingsSource.review.more': { one: '{count} ligne de plus', other: '{count} lignes de plus' },
  'settingsSource.review.removed': 'Lignes supprimées',
  'settingsSource.review.same': 'Rien à modifier : le fichier dit déjà cela.',
  'settingsSource.save': 'Enregistrer',
} as const satisfies CatalogOf<MessageKey>;
