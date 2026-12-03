// Italian `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Il canvas',
  'recovery.pane.codeView': 'La vista codice',
  'recovery.pane.leftPanel': 'Questo pannello',
  'recovery.pane.rightPanel': 'Questo pannello',
  'recovery.reason.loadFailed': 'Impossibile caricare la finestra dell’app ({description}, codice {code}).',
  'recovery.reason.loopGuard': 'È stata ricaricata {count} volte e continuava a fallire, quindi Stacki ha smesso di riprovare.',
  'recovery.reason.renderError': 'L’interfaccia è andata in crash durante il disegno: {message}',
  'recovery.reason.rendererGone': 'La finestra dell’app si è fermata in modo imprevisto ({reason}).',
  'recovery.screen.copied': 'Copiato',
  'recovery.screen.copyDetails': 'Copia dettagli',
  'recovery.screen.filesSafe': 'I file del progetto su disco non sono stati modificati.',
  'recovery.screen.openProject': 'Apri un altro progetto',
  'recovery.screen.reload': 'Ricarica',
  'recovery.screen.title': 'Stacki deve ripristinarsi',
} as const satisfies CatalogOf<MessageKey>;
