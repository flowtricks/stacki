// Turkish `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'Yazı kimliği',
  'cmsFeed.idFrom.link': 'Yazı bağlantısı',
  'cmsFeed.idFrom.title': 'Yazı başlığı',
  'cmsFeed.menu.open': 'Akışı tarayıcıda aç',
  'cmsFeed.menu.replace': 'Bağlantıyı değiştir…',
  'cmsFeed.notFeedSource': '{collection} bir akış kaynağı değil.',
  'cmsFeed.pageWithoutFeed': 'Bu sayfa bir akış belirtmiyor. Bunun yerine akışın kendi adresini yapıştırın.',
  'cmsFeed.problem.badCharacter': 'Bu akışta, akışlarda izin verilmeyen bir karakter var (satır {line}, sütun {column}).',
  'cmsFeed.problem.declarations': 'Bu akış kendi varlık tanımlarını bildiriyor; Stacki bunları güvenlik için okumaz.',
  'cmsFeed.problem.malformed': 'Bu akışın işaretlemesinde bir hata var (satır {line}, sütun {column}).',
  'cmsFeed.problem.notFeed': 'Bu bağlantı bir dosya açıyor ama RSS veya Atom akışı değil.',
  'cmsFeed.problem.notUtf8': 'Bu akış geçerli bir UTF-8 metni değil.',
  'cmsFeed.problem.otherEncoding': 'Bu akış UTF-8 metni olarak kaydedilmemiş. Sahibinden UTF-8 olarak yayımlamasını isteyin.',
  'cmsFeed.problem.tooBig': 'Bu akış güvenle okunamayacak kadar büyük bir yapıda (satır {line}, sütun {column}).',
  'cmsFeed.problem.tooLarge': 'Bu akış 5 MB’tan büyük.',
  'cmsFeed.problem.tooManyItems': 'Bu akışta 1.000’den fazla yazı var.',
  'cmsFeed.refresh.done': {
    one: 'Akış güncellendi: {count} yazı.',
    other: 'Akış güncellendi: {count} yazı.',
  },
  'cmsFeed.remove.tip': 'Yazıların kayıtlı kopyası da silinir. Geri al her şeyi geri getirir.',
  'cmsFeed.replace.action': 'Değiştir',
  'cmsFeed.replace.title': 'Akış bağlantısını değiştir',
  'cmsFeed.step.address': 'Akış veya web sitesi adresi',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Akış',
  'cmsFeed.step.chooseTip': 'Bu web sitesi {count} akış sunuyor. Birini seçin.',
  'cmsFeed.step.find': 'Akışı bul',
  'cmsFeed.step.idFrom': 'Sayfa adreslerinin kaynağı',
  'cmsFeed.step.itemsMax': 'Saklanacak yazılar',
  'cmsFeed.step.itemsMaxTip': 'En yeni yazılar, en fazla 200.',
  'cmsFeed.step.plainTextTip': 'Yazılar düz metin olarak saklanır: biçimlendirme dışarıda bırakılır.',
  'cmsFeed.step.postCount': {
    one: '{count} yazı',
    other: '{count} yazı',
  },
  'cmsFeed.step.preview': 'İlk yazılar: {title}',
  'cmsFeed.step.snapshot': 'Sitede bir kopya kaydet',
  'cmsFeed.step.snapshotTip': 'Site oluşturulurken akışa ulaşılamazsa bu kayıtlı kopya kullanılır.',
  'cmsFeed.step.suggested': 'Önerilen',
  'cmsFeed.undo.replace': 'Akış bağlantısını değiştir',
} as const satisfies CatalogOf<MessageKey>;
