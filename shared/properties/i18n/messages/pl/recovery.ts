// Polish `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Kanwa',
  'recovery.pane.codeView': 'Widok kodu',
  'recovery.pane.leftPanel': 'Ten panel',
  'recovery.pane.rightPanel': 'Ten panel',
  'recovery.reason.loadFailed': 'Nie udało się wczytać okna aplikacji ({description}, kod {code}).',
  'recovery.reason.loopGuard': 'Został odświeżony {count} razy i wciąż zawodził, więc Stacki przestał próbować.',
  'recovery.reason.renderError': 'Interfejs uległ awarii podczas rysowania: {message}',
  'recovery.reason.rendererGone': 'Okno aplikacji nieoczekiwanie się zatrzymało ({reason}).',
  'recovery.screen.copied': 'Skopiowano',
  'recovery.screen.copyDetails': 'Kopiuj szczegóły',
  'recovery.screen.filesSafe': 'Pliki projektu na dysku nie zostały zmienione.',
  'recovery.screen.openProject': 'Otwórz inny projekt',
  'recovery.screen.reload': 'Wczytaj ponownie',
  'recovery.screen.title': 'Stacki musi się odzyskać',
} as const satisfies CatalogOf<MessageKey>;
