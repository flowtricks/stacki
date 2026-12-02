// Turkish `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'Sitenizi barındırıcısında çalıştıran paket. Yayımladığınızda ayarlanır.',
  'configSite.buildAssets': 'Varlık klasörü adı',
  'configSite.buildAssetsHelp': 'Derlenen stillerin ve betiklerin gittiği klasör, _astro gibi. Yalnızca barındırıcınız başka bir ad gerektiriyorsa değiştirin.',
  'configSite.buildConcurrency': 'Aynı anda derlenen sayfalar',
  'configSite.buildConcurrencyHelp': 'Kaç sayfanın yan yana derlendiği. Derlemeler yavaş değilse ve bilgisayarınızda boş bellek yoksa 1’de bırakın.',
  'configSite.buildRedirects': 'Yönlendirme sayfalarını derle',
  'configSite.buildRedirectsHelp':
    'Site derlenirken her yönlendirme için küçük bir sayfa oluşturur. Barındırıcınız yönlendirmeleri kendisi yanıtlıyorsa kapatın.',
  'configSite.cacheDir': 'Önbellek klasörü',
  'configSite.cacheDirHelp': 'Astro’nun bir sonraki derleme hızlansın diye dosyaları derlemeler arasında sakladığı yer.',
  'configSite.compressHtml': 'HTML’yi sıkıştır',
  'configSite.compressHtml.jsx': 'Kelimeler arası boşlukları koru',
  'configSite.compressHtmlHelp': 'Sayfalarınızın HTML’indeki fazla boşlukları kaldırır, böylece biraz daha hızlı yüklenir.',
  'configSite.integrationsHelp': 'Astro’yu genişleten eklentiler, site haritası veya React gibi.',
  'configSite.outDir': 'Derleme klasörü',
  'configSite.outDirHelp': 'Derlenen sitenin kaydedildiği yer, ./dist gibi. Yayımlanan budur.',
  'configSite.outputHelp': 'Sayfaların önceden mi derlendiği yoksa ziyaret edildiğinde mi oluşturulduğu. Sitenin nasıl yayımlandığına göre ayarlanır.',
  'configSite.prerenderConflict': 'İki sayfa aynı adresi paylaştığında',
  'configSite.prerenderConflict.error': 'Derlemeyi durdur',
  'configSite.prerenderConflict.ignore': 'Yoksay',
  'configSite.prerenderConflict.warn': 'Uyar ve devam et',
  'configSite.prerenderConflictHelp': 'Derlenmiş bir sayfa ile istek üzerine oluşturulan bir sayfa aynı adrese sahip olduğunda ne olacağı.',
  'configSite.publicDir': 'Herkese açık klasör',
  'configSite.publicDirHelp': 'Buradaki dosyalar olduğu gibi siteye kopyalanır, favicon.ico veya robots.txt gibi.',
  'configSite.redirectsHelp': 'Ziyaretçileri başka sayfalara gönderen adresler.',
  'configSite.root': 'Proje klasörü',
  'configSite.rootHelp': 'Astro’nun proje saydığı klasör. Stacki projeyi kendi klasöründen açar.',
  'configSite.scopedStyleStrategy': 'Bileşen stili yöntemi',
  'configSite.scopedStyleStrategy.attribute': 'Veri öznitelikleri',
  'configSite.scopedStyleStrategy.class': 'Sınıf adları',
  'configSite.scopedStyleStrategy.where': 'Düşük öncelikli seçiciler',
  'configSite.scopedStyleStrategyHelp':
    'Astro’nun bir bileşenin stillerini o bileşenle nasıl sınırlı tuttuğu. Yalnızca stiller beklenmedik şekilde birbirini ezerse değiştirin.',
  'configSite.srcDir': 'Kaynak klasörü',
  'configSite.srcDirHelp': 'Sayfalarınızın, bileşenlerinizin ve düzenlerinizin durduğu yer, ./src gibi.',
} as const satisfies CatalogOf<MessageKey>;
