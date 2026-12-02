// Indonesian `configVite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configVite';

export const messages = {
  'configVite.alias': 'Pintasan impor',
  'configVite.aliasHelp': 'Nama singkat untuk folder, seperti @components → /src/components, agar impor tetap singkat.',
  'configVite.allowedHosts': 'Alamat server dev yang diizinkan',
  'configVite.allowedHostsHelp': 'Nama lain yang dijawab oleh server dev Vite, seperti mysite.test.',
  'configVite.assetsInlineLimit': 'Sematkan file kecil (byte)',
  'configVite.assetsInlineLimitHelp': 'Gambar dan font yang lebih kecil dari ini masuk ke dalam CSS atau skrip alih-alih menjadi file terpisah.',
  'configVite.chunkSizeWarning': 'Peringatan skrip besar (kB)',
  'configVite.chunkSizeWarningHelp': 'Build memberi peringatan untuk skrip yang lebih besar dari ini. Tidak mengubah apa pun di situs.',
  'configVite.cssCodeSplit': 'Pisahkan CSS per halaman',
  'configVite.cssCodeSplitHelp': 'Setiap halaman hanya memuat gaya yang dipakainya. Jika mati, semua gaya ada dalam satu file.',
  'configVite.cssMinify': 'Minify CSS', // same
  'configVite.cssMinifyHelp': 'Memperkecil stylesheet. Lightning CSS adalah alat bawaannya.',
  'configVite.cssTarget': 'Dukungan browser untuk CSS',
  'configVite.cssTargetDefault': 'Sama seperti JavaScript',
  'configVite.cssTargetHelp':
    'Browser lama yang jadi target penulisan CSS, seperti safari15.4. CSS yang lebih baru ditulis ulang agar browser itu memahaminya.',
  'configVite.cssTransformer': 'Pemroses CSS',
  'configVite.cssTransformerHelp': 'Alat yang memproses CSS Anda saat build: PostCSS atau Lightning CSS.',
  'configVite.devSourcemap': 'Source map CSS di pratinjau',
  'configVite.devSourcemapHelp': 'Alat browser menunjukkan dari file dan baris mana setiap gaya berasal saat Anda melihat pratinjau.',
  'configVite.minify': 'Minify JavaScript', // same
  'configVite.minifyHelp': 'Memperkecil skrip. Oxc adalah alat bawaannya.',
  'configVite.optimizeExclude': 'Lewati pra-bundling',
  'configVite.optimizeExcludeHelp': 'Paket yang harus dimuat pratinjau apa adanya. Pakai saat sebuah paket rusak setelah pra-bundling.',
  'configVite.optimizeInclude': 'Pra-bundling paket',
  'configVite.optimizeIncludeHelp': 'Paket yang disiapkan lebih dulu, agar pratinjau mulai dan memuat ulang lebih cepat.',
  'configVite.plugins': 'Plugin Vite',
  'configVite.pluginsHelp': 'Plugin yang ditambahkan astro.config Anda ke Vite, seperti Tailwind. Plugin adalah kode, jadi di sini hanya didaftar.',
  'configVite.proxy': 'Proxy pratinjau',
  'configVite.proxyHelp': 'Meneruskan sebagian permintaan pratinjau ke server lain, seperti API. Ditulis sebagai kode.',
  'configVite.reportCompressedSize': 'Laporkan ukuran terkompresi',
  'configVite.reportCompressedSizeHelp': 'Mendaftar ukuran terkompresi setiap file setelah build. Jika mati, build besar sedikit lebih cepat.',
  'configVite.sourcemap': 'Source map',
  'configVite.sourcemap.file': 'File terpisah',
  'configVite.sourcemap.hidden': 'File, tanpa tautan',
  'configVite.sourcemap.inline': 'Di dalam setiap skrip',
  'configVite.sourcemapHelp':
    'Memetakan skrip hasil build kembali ke kode Anda untuk debugging. Siapa pun bisa membacanya, jadi biarkan mati untuk situs publik.',
  'configVite.ssrExternal': 'Jangan masukkan ke build server',
  'configVite.ssrExternalHelp': 'Paket yang dimuat apa adanya saat halaman dibuat sesuai permintaan.',
  'configVite.ssrNoExternal': 'Bundel ke dalam build server',
  'configVite.ssrNoExternalHelp': 'Paket yang dibangun ke dalam kode server alih-alih dimuat dari node_modules.',
  'configVite.target': 'Dukungan browser untuk JavaScript',
  'configVite.targetHelp': 'Browser lama yang jadi target penulisan skrip, seperti es2020 atau safari15.4. Sintaks yang lebih baru ditulis ulang untuk mereka.',
} as const satisfies CatalogOf<MessageKey>;
