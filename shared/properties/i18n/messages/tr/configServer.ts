// Turkish `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'En büyük form veya eylem isteği',
  'configServer.actionBodySizeHelp': 'Bir formun veya eylemin istek üzerine oluşturulan bir sayfaya gönderebileceği en çok veri, bayt olarak. Varsayılan 1 MB.',
  'configServer.allowedDomains': 'İzin verilen yönlendirme sunucuları',
  'configServer.allowedDomainsHelp': 'Sitenizin önündeki bir proxy’nin istekleri yönlendirirken adını verebileceği sunucular. Kod olarak yazılır.',
  'configServer.allowedHosts': 'İzin verilen önizleme adresleri',
  'configServer.allowedHostsHelp': 'Önizlemenin açılabileceği diğer adlar, mysite.test gibi. Bir tünel veya proxy ona yönlendirdiğinde gerekir.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'Tarayıcılara hangi betik ve stillerin çalışabileceğini söyleyen bir ilke ekler. Ayrıntılı ilkeler kod olarak yazılır.',
  'configServer.envSchemaHelp': 'Sitenizin beklediği ortam değişkenleri, adlarıyla. Türleri ve değerleri kodda ve .env dosyalarında kalır.',
  'configServer.headers': 'Önizleme başlıkları',
  'configServer.headersHelp': 'Önizlemenin her sayfayla birlikte gönderdiği ek HTTP başlıkları. Kod olarak yazılır.',
  'configServer.islandBodySize': 'En büyük sunucu adası isteği',
  'configServer.islandBodySizeHelp': 'Bir sunucu adasının geri gönderebileceği en çok veri, bayt olarak. Varsayılan 1 MB.',
  'configServer.open': 'Tarayıcı sekmesi aç',
  'configServer.openHelp': 'Astro’nun kendi sunucusu başladığında tarayıcınızı açar. Stacki’nin önizlemesi buna ihtiyaç duymaz.',
  'configServer.toolbarPlacement': 'Araç çubuğu konumu',
  'configServer.toolbarPlacement.center': 'Alt orta',
  'configServer.toolbarPlacement.left': 'Alt sol',
  'configServer.toolbarPlacement.right': 'Alt sağ',
  'configServer.toolbarPlacementHelp': 'Astro’nun araç çubuğunun önizlemede nerede durduğu.',
  'configServer.validateSecrets': 'Başlangıçta gizlileri denetle',
  'configServer.validateSecretsHelp': 'Gizli değişkenlerin, yalnızca bir sayfa kullandığında değil, site başlarken de mevcut olduğunu denetler.',
} as const satisfies CatalogOf<MessageKey>;
