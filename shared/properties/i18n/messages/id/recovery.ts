// Indonesian `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Kanvas',
  'recovery.pane.codeView': 'Tampilan kode',
  'recovery.pane.leftPanel': 'Panel ini',
  'recovery.pane.rightPanel': 'Panel ini',
  'recovery.reason.loadFailed': 'Jendela aplikasi tidak dapat dimuat ({description}, kode {code}).',
  'recovery.reason.loopGuard': 'Jendela dimuat ulang {count} kali dan terus gagal, sehingga Stacki berhenti mencoba.',
  'recovery.reason.renderError': 'Antarmuka crash saat menggambar: {message}',
  'recovery.reason.rendererGone': 'Jendela aplikasi berhenti secara tak terduga ({reason}).',
  'recovery.screen.copied': 'Tersalin',
  'recovery.screen.copyDetails': 'Salin detail',
  'recovery.screen.filesSafe': 'File proyek Anda di disk tidak berubah.',
  'recovery.screen.openProject': 'Buka proyek lain',
  'recovery.screen.reload': 'Muat ulang',
  'recovery.screen.title': 'Stacki perlu dipulihkan',
} as const satisfies CatalogOf<MessageKey>;
