// French `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Le canevas',
  'recovery.pane.codeView': 'La vue du code',
  'recovery.pane.leftPanel': 'Ce panneau',
  'recovery.pane.rightPanel': 'Ce panneau',
  'recovery.reason.loadFailed': 'La fenêtre de l’app n’a pas pu se charger ({description}, code {code}).',
  'recovery.reason.loopGuard': 'Elle a été rechargée {count} fois et a continué d’échouer, donc Stacki a arrêté d’essayer.',
  'recovery.reason.renderError': 'L’interface a planté pendant l’affichage : {message}',
  'recovery.reason.rendererGone': 'La fenêtre de l’app s’est arrêtée de façon inattendue ({reason}).',
  'recovery.screen.copied': 'Copié',
  'recovery.screen.copyDetails': 'Copier les détails',
  'recovery.screen.filesSafe': 'Les fichiers de ton projet sur le disque n’ont pas été modifiés.',
  'recovery.screen.openProject': 'Ouvrir un autre projet',
  'recovery.screen.reload': 'Recharger',
  'recovery.screen.title': 'Stacki doit récupérer',
} as const satisfies CatalogOf<MessageKey>;
