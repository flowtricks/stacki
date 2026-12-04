// Turkish `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Yazı tiplerini göster',
  'fontOrigins.adobe.notFound': 'Adobe Fonts’ta bu kimliğe sahip yayımlanmış bir web projesi yok. Kimliği kontrol et ve projeyi fonts.adobe.com’da yayımla.',
  'fontOrigins.adobe.project': 'Web projesi kimliği',
  'fontOrigins.adobe.projectHelp':
    'fonts.adobe.com’da Adobe Fonts’um bölümünü, ardından Web Projeleri’ni aç. Kimlik, projenin yanında gösterilen kısa koddur. Bir parola değildir: projeyi kullanan her sayfa onu gösterir. Stacki Adobe parolanı asla sormaz.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki bu sağlayıcıyı okuyamıyor, bu yüzden onu yazıldığı gibi bırakıyor. Kodda değiştir.',
  'fontOrigins.draft.package': 'Yazı tipinin geldiği paketi seç.',
  'fontOrigins.draft.project': 'Adobe Fonts web projenin kimliğini yaz.',
  'fontOrigins.freeCommercial': 'Ticari kullanım için ücretsiz',
  'fontOrigins.fromProvider': 'Kaynak: {provider}',
  'fontOrigins.package.add': 'Paket ekle…',
  'fontOrigins.package.choose': 'Bir paket seç',
  'fontOrigins.package.chooseFamily': 'Bir yazı tipi seç',
  'fontOrigins.package.family': 'Yazı tipi',
  'fontOrigins.package.familyHelp': 'Paketin stil sayfasının tanımladığı yazı tipleri.',
  'fontOrigins.package.none': 'Bu projede henüz yazı tipi paketi yok.',
  'fontOrigins.package.notInstalled': 'package.json içinde, henüz kurulmadı',
  'fontOrigins.package.package': 'Paket',
  'fontOrigins.package.packageHelp':
    'Projenin package.json dosyasında listelenen yazı tipi paketleri. Site derlendiğinde Astro yazı tipinin dosyalarını paketten okur.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Desteklenmiyor olabilir',
  'fontOrigins.support.missing': '{name} bu yazı tipinde yok, bu yüzden etkisi olmaz.',
  'fontOrigins.support.remove': '{name} öğesini çıkar',
  'fontOrigins.support.unknown': 'Bu yazı tipinin neyi desteklediği kontrol edilemedi.',
} as const satisfies CatalogOf<MessageKey>;
