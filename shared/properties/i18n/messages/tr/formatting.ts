// Turkish `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Prettier’a Astro desteği ekle',
  'formatting.astro.added': 'Prettier artık .astro dosyalarını biçimlendiriyor.',
  'formatting.astro.adding': 'Prettier’a Astro desteği ekleniyor…',
  'formatting.astro.copy': 'Satırları kopyala',
  'formatting.astro.failed': 'Stacki, Prettier’a Astro desteği ekleyemedi.',
  'formatting.astro.failedDetail': 'Stacki, Prettier’a Astro desteği ekleyemedi: {detail}',
  'formatting.astro.manualBody':
    'Bu Prettier yapılandırması kod olarak yazılmış, bu yüzden Stacki onu sana bırakıyor. Bu satırları ekle, sonra yeniden biçimlendir.',
  'formatting.astro.manualTitle': 'Bu satırları {file} dosyasına ekle',
  'formatting.choice.none': 'Biçimlendirici yok',
  'formatting.choice.notInstalled': 'Bu projede kurulu değil',
  'formatting.choice.project': 'Bu projeden',
  'formatting.choice.projectDetected': 'Bu projeden ({formatter})',
  'formatting.choice.projectNothing': 'Bu projeden (bulunamadı)',
  'formatting.create.label': 'Biçimlendirici',
  'formatting.formatterFallback': 'Biçimlendirici',
  'formatting.reason.astroSupport': 'Prettier’ın .astro dosyalarını biçimlendirmek için Astro eklentisine ihtiyacı var.',
  'formatting.reason.notInstalled': '{formatter} bu projede kurulu değil. Kur, sonra tekrar dene.',
  'formatting.reason.other': 'Bu proje {formatter} ile biçimlendiriliyor, Stacki bunu henüz çalıştıramıyor.',
  'formatting.reason.setting': 'Biçimlendirme bu proje için Ayarlar > Düzenleyici ayarları bölümünde kapalı.',
  'formatting.settings.formatter.info': 'Kodu bu projede kurulu biçimlendiriciyle, onun kendi ayarlarını kullanarak biçimlendirir. Kısayol: {shortcut}.',
  'formatting.settings.formatter.label': 'Biçimlendirici',
  'formatting.settings.saveFailed': 'Stacki biçimlendirici ayarını kaydedemedi.',
  'formatting.settings.unreadable': 'Projenin biçimlendirici ayarı okunamadı, bu yüzden varsayılanlar kullanılıyor. Buradaki bir değişiklik onu değiştirir.',
} as const satisfies CatalogOf<MessageKey>;
