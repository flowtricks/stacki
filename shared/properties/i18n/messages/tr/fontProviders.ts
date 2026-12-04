// Turkish `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Yazı tiplerini göster',
  'fontProviders.adobe.notFound': 'Adobe Fonts’ta bu kimliğe sahip yayımlanmış bir web projesi yok. Kimliği kontrol et ve projeyi fonts.adobe.com’da yayımla.',
  'fontProviders.adobe.project': 'Web projesi kimliği',
  'fontProviders.adobe.projectHelp':
    'fonts.adobe.com’da Adobe Fonts’um bölümünü, ardından Web Projeleri’ni aç. Kimlik, projenin yanında gösterilen kısa koddur. Bir parola değildir: projeyi kullanan her sayfa onu gösterir. Stacki Adobe parolanı asla sormaz.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki bu sağlayıcıyı okuyamıyor, bu yüzden onu yazıldığı gibi bırakıyor. Kodda değiştir.',
  'fontProviders.draft.package': 'Yazı tipinin geldiği paketi seç.',
  'fontProviders.draft.project': 'Adobe Fonts web projenin kimliğini yaz.',
  'fontProviders.freeCommercial': 'Ticari kullanım için ücretsiz',
  'fontProviders.fromProvider': 'Kaynak: {provider}',
  'fontProviders.package.add': 'Paket ekle…',
  'fontProviders.package.choose': 'Bir paket seç',
  'fontProviders.package.chooseFamily': 'Bir yazı tipi seç',
  'fontProviders.package.family': 'Yazı tipi',
  'fontProviders.package.familyHelp': 'Paketin stil sayfasının tanımladığı yazı tipleri.',
  'fontProviders.package.none': 'Bu projede henüz yazı tipi paketi yok.',
  'fontProviders.package.notInstalled': 'package.json içinde, henüz kurulmadı',
  'fontProviders.package.package': 'Paket',
  'fontProviders.package.packageHelp':
    'Projenin package.json dosyasında listelenen yazı tipi paketleri. Site derlendiğinde Astro yazı tipinin dosyalarını paketten okur.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Desteklenmiyor olabilir',
  'fontProviders.support.missing': '{name} bu yazı tipinde yok, bu yüzden etkisi olmaz.',
  'fontProviders.support.remove': '{name} öğesini çıkar',
  'fontProviders.support.unknown': 'Bu yazı tipinin neyi desteklediği kontrol edilemedi.',
} as const satisfies CatalogOf<MessageKey>;
