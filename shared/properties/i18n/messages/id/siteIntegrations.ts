// Indonesian `siteIntegrations` strings (Settings > Site, the Add-ons rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteIntegrations';

export const messages = {
  'siteIntegrations.addItem': 'Tambahkan ke {option}',
  'siteIntegrations.addItemPlaceholder': 'Tambah…',
  'siteIntegrations.codeHelp': 'Dihitung oleh kode, jadi Stacki hanya menampilkannya dan tidak mengubahnya. Buka sebagai kode untuk mengeditnya.',
  'siteIntegrations.done.option': 'Opsi pengaya disimpan.',
  'siteIntegrations.done.remove': 'Pengaya dihapus dari astro.config.',
  'siteIntegrations.error.code': 'Pengaya ini ditulis dengan cara yang tidak bisa diubah Stacki dengan aman. Ubah sebagai kode.',
  'siteIntegrations.error.undo': 'Perubahan pengaya itu tidak bisa dibatalkan. astro.config mungkin sudah berubah sejak itu.',
  'siteIntegrations.invalidNumber': '{option} menerima angka.',
  'siteIntegrations.notDirect':
    'Pengaya ini ditambahkan oleh kode (di balik kondisi, atau dalam daftar yang dibuat kode), jadi hanya ditampilkan di sini, tidak diubah.',
  'siteIntegrations.option.exclude': 'File yang dikecualikan',
  'siteIntegrations.option.include': 'File yang disertakan',
  'siteIntegrations.option.mdx.gfm': 'Markdown gaya GitHub',
  'siteIntegrations.option.mdx.optimize': 'Optimalkan hasil',
  'siteIntegrations.option.mdx.syntaxHighlight': 'Penyorotan kode',
  'siteIntegrations.option.preact.compat': 'Kompatibilitas React',
  'siteIntegrations.option.sitemap.changefreq': 'Frekuensi perubahan',
  'siteIntegrations.option.sitemap.customPages': 'Halaman tambahan',
  'siteIntegrations.option.sitemap.entryLimit': 'Halaman per file sitemap',
  'siteIntegrations.option.sitemap.filter': 'Halaman yang dikecualikan',
  'siteIntegrations.option.sitemap.i18n': 'Bahasa',
  'siteIntegrations.option.sitemap.lastmod': 'Terakhir diubah',
  'siteIntegrations.option.sitemap.priority': 'Prioritas',
  'siteIntegrations.option.tailwind.applyBaseStyles': 'Gaya dasar',
  'siteIntegrations.options': 'Opsi',
  'siteIntegrations.remove': 'Hapus {name}',
  'siteIntegrations.removeItem': 'Hapus {item}',
  'siteIntegrations.resolvedHelp': 'Nilai yang diberikan astro.config, dibaca dari file tanpa menjalankannya.',
  'siteIntegrations.undo.option': 'Ubah opsi pengaya',
  'siteIntegrations.undo.remove': 'Hapus pengaya',
} as const satisfies CatalogOf<MessageKey>;
