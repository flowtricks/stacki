// Turkish `cmsSheet` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.link.credentials': 'Kullanıcı adını ve parolayı bağlantıdan kaldırın. Burada yalnızca herkese açık bağlantılar çalışır.',
  'cmsSheet.link.empty': 'Bir Google Sheet veya CSV dosyasının bağlantısını yapıştırın.',
  'cmsSheet.link.lookalike': 'Bu adres yalnızca Google Sheets’e benziyor. Bağlantıyı Google Sheets’te Paylaş’tan kopyalayın.',
  'cmsSheet.link.notALink': 'Bu, tam bir web adresi değil. Bağlantıyı kontrol edip yeniden yapıştırın.',
  'cmsSheet.link.notASheet': 'Bu bir Google bağlantısı ama bir tabloya ait değil. Tabloyu açıp bağlantısını kopyalayın.',
  'cmsSheet.link.notHttps': 'Burada yalnızca https:// ile başlayan bağlantılar çalışır.',
  'cmsSheet.link.privateAddress': 'Bu bağlantı bu bilgisayara veya özel bir ağa işaret ediyor. Burada yalnızca herkese açık bağlantılar çalışır.',
  'cmsSheet.link.tooLong': 'Bu bağlantı çok uzun. Google Sheets’te Paylaş’tan yeniden kopyalayın.',
  'cmsSheet.link.unknownSheetLink': 'Stacki bu Google Sheets bağlantısını tanımıyor. Google Sheets’te Paylaş’tan kopyalayın.',
  'cmsSheet.listing.notFetched': '{collection} bu bilgisayarda henüz alınmadı. Yenile’yi kullanın.',
  'cmsSheet.menu.openGoogle': 'Google Sheets’te aç',
  'cmsSheet.menu.replace': 'Bağlantıyı değiştir…',
  'cmsSheet.notASheet': '{collection}, Stacki’nin eklediği bir tablo kaynağı değil.',
  'cmsSheet.problem.movedAway': 'Bu bağlantı Stacki’yi başka bir siteye yönlendiriyor, bu yüzden Stacki izlemez.',
  'cmsSheet.problem.notFound': 'Google Sheets bu tabloyu bulamıyor. Bağlantıyı kontrol edin.',
  'cmsSheet.problem.notShared': 'Bu tablo paylaşılmamış. “Bağlantıya sahip olan herkes” olarak ayarlayın.',
  'cmsSheet.problem.webPage': 'Bu bağlantı bir CSV dosyası değil, bir web sayfası açıyor.',
  'cmsSheet.refusal.addresses': 'Bu tablodaki bazı satırların sayfa adresi yok ya da aynı adresi paylaşıyor. Bunları tabloda düzeltip yeniden yükleyin.',
  'cmsSheet.refusal.columnsChanged': 'Bu tablonun sütunları eşleşmiyor. Yeniden yükleyin ya da aynı sütunlara sahip bir tablo kullanın.',
  'cmsSheet.refusal.unreadable': 'Bu tablo bir tablo olarak okunamadı.',
  'cmsSheet.replace.confirm': 'Bağlantıyı değiştir',
  'cmsSheet.replace.tip': 'Sayfalarınız doğru değerleri göstermeye devam etsin diye yeni bağlantıda aynı sütunlar olmalı.',
  'cmsSheet.replace.title': '{collection} bağlantısını değiştir',
  'cmsSheet.settings.columnsInSheet': 'Bu koleksiyonun sütunları tablodan gelir. Onları orada değiştirip yenileyin.',
  'cmsSheet.step.csvLink': '{host} üzerindeki CSV dosyası',
  'cmsSheet.step.firstTab': 'İlk sekme',
  'cmsSheet.step.googleSheet': 'Google Sheet', // same
  'cmsSheet.step.link': 'Bağlantı',
  'cmsSheet.step.linkPlaceholder': 'Google Sheets veya CSV bağlantısı yapıştırın',
  'cmsSheet.step.linkTip':
    'Tabloyu “Bağlantıya sahip olan herkes” olarak paylaşın ya da web’de yayınlayın, sonra bağlantısını yapıştırın. Herkese açık her CSV bağlantısı da çalışır. Yalnızca herkese açık veriler: oturum açma yok, anahtar yok.',
  'cmsSheet.step.load': 'Yükle',
  'cmsSheet.step.loadAgain': 'Yeniden yükle',
  'cmsSheet.step.publishedSheet': 'Yayınlanmış Google Sheet',
  'cmsSheet.step.snapshot': 'Projeye bir kopya kaydet',
  'cmsSheet.step.snapshotTip':
    'Satırları {file} içinde tutar, böylece tabloya ulaşılamadığında bile siteniz derlenmeye devam eder. Stacki kopyayı her yenilemede günceller.',
  'cmsSheet.step.tab': '{tab} sekmesi',
  'cmsSheet.step.tabTip': 'Başka bir sekme kullanmak için onu Google Sheets’te açıp bağlantıyı yeniden kopyalayın.',
  'cmsSheet.undo.replace': 'Tablo bağlantısını değiştir',
} as const satisfies CatalogOf<MessageKey>;
