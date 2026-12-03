// German `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Die Arbeitsfläche',
  'recovery.pane.codeView': 'Die Codeansicht',
  'recovery.pane.leftPanel': 'Dieses Panel',
  'recovery.pane.rightPanel': 'Dieses Panel',
  'recovery.reason.loadFailed': 'Das Fenster konnte nicht geladen werden ({description}, Code {code}).',
  'recovery.reason.loopGuard': 'Es wurde {count}-mal neu geladen und schlug immer wieder fehl, deshalb hat Stacki aufgehört.',
  'recovery.reason.renderError': 'Die Oberfläche ist beim Zeichnen abgestürzt: {message}',
  'recovery.reason.rendererGone': 'Das Fenster wurde unerwartet beendet ({reason}).',
  'recovery.screen.copied': 'Kopiert',
  'recovery.screen.copyDetails': 'Details kopieren',
  'recovery.screen.filesSafe': 'Deine Projektdateien auf der Festplatte wurden nicht verändert.',
  'recovery.screen.openProject': 'Anderes Projekt öffnen',
  'recovery.screen.reload': 'Neu laden',
  'recovery.screen.title': 'Stacki muss sich erholen',
} as const satisfies CatalogOf<MessageKey>;
