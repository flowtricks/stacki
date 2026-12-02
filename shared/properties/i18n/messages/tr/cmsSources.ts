// Turkish `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection} okunamadı: {detail}',
  'cmsSources.backend.readOnly': '{collection} burada salt okunur.',
  'cmsSources.kind.codeLoader': 'Kodla oluşturulur',
  'cmsSources.kind.connectedCms': 'Bağlı CMS',
  'cmsSources.kind.contentCollection': 'Koleksiyon',
  'cmsSources.kind.csvFile': 'Elektronik tablo dosyası (CSV)',
  'cmsSources.kind.dataFile': 'Veri dosyası',
  'cmsSources.kind.restApi': 'API (JSON bağlantısı)',
  'cmsSources.kind.rssFeed': 'Blog veya haber akışı (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet veya CSV bağlantısı',
  'cmsSources.readOnly.builtByCode': 'Bu satırları sitenizdeki kod oluşturuyor, bu yüzden burada değiştirilemez.',
  'cmsSources.readOnly.differsFromBuild': 'Siteniz bu dosyayı Stacki’den farklı okuyor, bu yüzden her satırı korumak için düzenleme kapalı.',
  'cmsSources.readOnly.label': 'Salt okunur',
  'cmsSources.readOnly.parserFailed': 'Bu dosya okunamadı: {detail}',
  'cmsSources.readOnly.refused': 'Bu koleksiyon salt okunur.',
  'cmsSources.readOnly.webSource': 'Bu satırlar web’den geliyor. Bulundukları yerde değiştirin.',
  'cmsSources.refresh.action': 'Yenile',
  'cmsSources.refresh.done': 'Güncel.',
  'cmsSources.refresh.failed': 'Güncellenemedi. Son satırlar gösteriliyor.',
  'cmsSources.refresh.local': 'Bu satırlar sitenizin dosyalarında.',
  'cmsSources.refresh.never': 'Henüz alınmadı',
  'cmsSources.refresh.nothing': 'Yenilenecek bir şey yok. Bu satırlar sitenizin dosyalarında.',
  'cmsSources.refresh.running': 'Yenileniyor…',
  'cmsSources.refresh.stale': 'Güncellenemedi. {time} tarihli veriler gösteriliyor.',
  'cmsSources.refresh.updated': '{time} güncellendi',
  'cmsSources.skipped': {
    one: '{count} satırın id veya slug değeri yok ya da başka bir satırla aynı, bu yüzden siteniz onu dışarıda bırakıyor.',
    other: '{count} satırın id veya slug değeri yok ya da başka bir satırla aynı, bu yüzden siteniz onları dışarıda bırakıyor.',
  },
  'cmsSources.support.astroMissing': 'Önce bu sitenin paketlerini yükleyin.',
  'cmsSources.support.needsAstro5': 'Astro 5 veya üstü gerekir.',
} as const satisfies CatalogOf<MessageKey>;
