// Turkish `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': '{option} içine ekle',
  'siteIntegrations.addItemPlaceholder': 'Ekle…',
  'siteIntegrations.codeHelp': 'Kod tarafından hesaplanır, bu yüzden Stacki onu gösterir ama değiştirmez. Düzenlemek için kod olarak açın.',
  'siteIntegrations.done.option': 'Eklenti seçeneği kaydedildi.',
  'siteIntegrations.done.remove': 'Eklenti astro.config içinden çıkarıldı.',
  'siteIntegrations.error.code': 'Bu eklenti, Stacki’nin güvenle değiştiremeyeceği bir biçimde yazılmış. Kod olarak değiştirin.',
  'siteIntegrations.error.undo': 'Eklentideki bu değişiklik geri alınamadı. astro.config o zamandan beri değişmiş olabilir.',
  'siteIntegrations.invalidNumber': '{option} bir sayı alır.',
  'siteIntegrations.notDirect':
    'Bu eklenti kodla ekleniyor (bir koşulun arkasında ya da kodla oluşturulan bir listede), bu yüzden burada gösterilir, değiştirilmez.',
  'siteIntegrations.option.exclude': 'Dışarıda bırakılacak dosyalar',
  'siteIntegrations.option.include': 'Dahil edilecek dosyalar',
  'siteIntegrations.option.mdx.gfm': 'GitHub tarzı Markdown',
  'siteIntegrations.option.mdx.optimize': 'Çıktıyı iyileştir',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Kod vurgulama',
  'siteIntegrations.option.preact.compat': 'React uyumluluğu',
  'siteIntegrations.option.sitemap.changefreq': 'Değişim sıklığı',
  'siteIntegrations.option.sitemap.customPages': 'Ek sayfalar',
  'siteIntegrations.option.sitemap.entryLimit': 'Site haritası dosyası başına sayfa',
  'siteIntegrations.option.sitemap.filter': 'Dışarıda bırakılacak sayfalar',
  'siteIntegrations.option.sitemap.i18n': 'Diller',
  'siteIntegrations.option.sitemap.lastmod': 'Son değişiklik',
  'siteIntegrations.option.sitemap.priority': 'Öncelik',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Temel stiller',
  'siteIntegrations.options': 'Seçenekler',
  'siteIntegrations.remove': '{name} öğesini kaldır',
  'siteIntegrations.removeItem': '{item} öğesini kaldır',
  'siteIntegrations.resolvedHelp': 'astro.config’in verdiği değer, dosya çalıştırılmadan okunur.',
  'siteIntegrations.undo.option': 'Eklenti seçeneğini değiştir',
  'siteIntegrations.undo.remove': 'Eklentiyi kaldır',
} as const satisfies CatalogOf<MessageKey>;
