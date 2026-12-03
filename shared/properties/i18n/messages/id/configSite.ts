// Indonesian `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.buildAssets': 'Nama folder aset',
  'configSite.buildAssetsHelp': 'Folder tempat gaya dan skrip hasil build disimpan, seperti _astro. Ubah hanya jika host Anda butuh nama lain.',
  'configSite.buildConcurrency': 'Halaman yang dibangun sekaligus',
  'configSite.buildConcurrencyHelp': 'Berapa halaman yang dibangun berdampingan. Biarkan di 1 kecuali build lambat dan komputer Anda punya memori lebih.',
  'configSite.buildRedirects': 'Bangun halaman pengalihan',
  'configSite.buildRedirectsHelp': 'Membuat halaman kecil untuk setiap pengalihan saat situs dibangun. Matikan jika host Anda menangani pengalihan sendiri.',
  'configSite.cacheDir': 'Folder cache',
  'configSite.cacheDirHelp': 'Tempat Astro menyimpan file di antara build agar build berikutnya lebih cepat.',
  'configSite.compressHtml': 'Kompres HTML',
  'configSite.compressHtml.jsx': 'Pertahankan spasi antar kata',
  'configSite.compressHtmlHelp': 'Menghapus spasi berlebih dari HTML halaman Anda agar dimuat sedikit lebih cepat.',
  'configSite.integrationsHelp': 'Pengaya yang memperluas Astro, seperti sitemap atau React.',
  'configSite.outDir': 'Folder build',
  'configSite.outDirHelp': 'Tempat situs hasil build disimpan, seperti ./dist. Inilah yang dipublikasikan.',
  'configSite.prerenderConflict': 'Saat dua halaman berbagi alamat',
  'configSite.prerenderConflict.error': 'Hentikan build',
  'configSite.prerenderConflict.ignore': 'Abaikan',
  'configSite.prerenderConflict.warn': 'Beri peringatan dan lanjutkan',
  'configSite.prerenderConflictHelp': 'Apa yang terjadi saat halaman hasil build dan halaman yang dibuat sesuai permintaan punya alamat yang sama.',
  'configSite.publicDir': 'Folder publik',
  'configSite.publicDirHelp': 'File di sini disalin ke situs apa adanya, seperti favicon.ico atau robots.txt.',
  'configSite.redirectsHelp': 'Alamat yang mengarahkan pengunjung ke halaman lain.',
  'configSite.root': 'Folder proyek',
  'configSite.rootHelp': 'Folder yang dianggap Astro sebagai proyek. Stacki membuka proyek dari folder aslinya.',
  'configSite.scopedStyleStrategy': 'Metode gaya komponen',
  'configSite.scopedStyleStrategy.attribute': 'Atribut data',
  'configSite.scopedStyleStrategy.class': 'Nama kelas',
  'configSite.scopedStyleStrategy.where': 'Selektor prioritas rendah',
  'configSite.scopedStyleStrategyHelp':
    'Cara Astro membatasi gaya sebuah komponen hanya untuk komponen itu. Ubah hanya jika gaya saling menimpa secara tak terduga.',
  'configSite.srcDir': 'Folder sumber',
  'configSite.srcDirHelp': 'Tempat halaman, komponen, dan layout Anda berada, seperti ./src.',
} as const satisfies CatalogOf<MessageKey>;
