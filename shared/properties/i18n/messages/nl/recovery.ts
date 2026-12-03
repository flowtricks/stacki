// Dutch `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Het canvas',
  'recovery.pane.codeView': 'De codeweergave',
  'recovery.pane.leftPanel': 'Dit paneel',
  'recovery.pane.rightPanel': 'Dit paneel',
  'recovery.reason.loadFailed': 'Het appvenster kon niet laden ({description}, code {code}).',
  'recovery.reason.loopGuard': 'Het is {count} keer opnieuw geladen en bleef mislukken, dus Stacki geeft het op.',
  'recovery.reason.renderError': 'De interface crashte tijdens het tekenen: {message}',
  'recovery.reason.rendererGone': 'Het appvenster is onverwacht gestopt ({reason}).',
  'recovery.screen.copied': 'Gekopieerd',
  'recovery.screen.copyDetails': 'Details kopiëren',
  'recovery.screen.filesSafe': 'De projectbestanden op je schijf zijn niet gewijzigd.',
  'recovery.screen.openProject': 'Ander project openen',
  'recovery.screen.reload': 'Opnieuw laden',
  'recovery.screen.title': 'Stacki moet herstellen',
} as const satisfies CatalogOf<MessageKey>;
