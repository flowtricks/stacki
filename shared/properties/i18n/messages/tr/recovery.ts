// Turkish `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'Tuval',
  'recovery.pane.codeView': 'Kod görünümü',
  'recovery.pane.leftPanel': 'Bu panel',
  'recovery.pane.rightPanel': 'Bu panel',
  'recovery.reason.loadFailed': 'Uygulama penceresi yüklenemedi ({description}, kod {code}).',
  'recovery.reason.loopGuard': '{count} kez yeniden yüklendi ve hata vermeyi sürdürdü, bu yüzden Stacki denemeyi bıraktı.',
  'recovery.reason.renderError': 'Arayüz çizilirken çöktü: {message}',
  'recovery.reason.rendererGone': 'Uygulama penceresi beklenmedik şekilde durdu ({reason}).',
  'recovery.screen.copied': 'Kopyalandı',
  'recovery.screen.copyDetails': 'Ayrıntıları kopyala',
  'recovery.screen.filesSafe': 'Diskteki proje dosyalarınız değiştirilmedi.',
  'recovery.screen.openProject': 'Başka bir proje aç',
  'recovery.screen.reload': 'Yeniden yükle',
  'recovery.screen.title': 'Stacki’nin kurtarılması gerekiyor',
} as const satisfies CatalogOf<MessageKey>;
