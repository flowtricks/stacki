// Indonesian `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Ruang kerja Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp': 'Membiarkan alat pengembang Chrome menyimpan suntingan langsung ke file proyek Anda saat pratinjau.',
  'configExperimental.clientPrerender': 'Prarender halaman yang ditautkan',
  'configExperimental.clientPrerenderHelp':
    'Browser yang didukung memuat penuh halaman yang sudah di-prefetch lebih awal, jadi terbuka seketika. Bekerja bersama Prefetch.',
  'configExperimental.collectionStorage': 'File penyimpanan konten',
  'configExperimental.collectionStorage.chunked': 'Dipecah menjadi bagian',
  'configExperimental.collectionStorage.single': 'Satu file',
  'configExperimental.collectionStorageHelp':
    'Memecah penyimpanan konten yang sangat besar menjadi file yang lebih kecil, untuk host yang membatasi ukuran file.',
  'configExperimental.contentIntellisense': 'Petunjuk editor konten',
  'configExperimental.contentIntellisenseHelp': 'Editor kode menyarankan kolom saat Anda menulis file konten seperti Markdown.',
  'configExperimental.incrementalBuild': 'Build inkremental',
  'configExperimental.incrementalBuildHelp': 'Melewati halaman yang data dan kodenya tidak berubah sejak build terakhir.',
  'configExperimental.legacyCollections': 'Koleksi konten lama',
  'configExperimental.legacyCollectionsHelp': 'Menjaga koleksi konten yang ditulis untuk Astro 4 tetap berfungsi selagi Anda memindahkannya.',
  'configExperimental.parallelPrerender': 'Build di beberapa core',
  'configExperimental.parallelPrerenderHelp':
    'Membangun halaman di beberapa core CPU sekaligus. Lebih cepat untuk situs besar, tetapi memakai lebih banyak memori.',
  'configExperimental.redirectPage': 'Halaman pengalihan khusus',
  'configExperimental.redirectPageHelp': 'Memakai src/pages/3xx.astro Anda sendiri untuk halaman yang dibuat pengalihan.',
  'configExperimental.svgOptimizer': 'Pengoptimal SVG',
  'configExperimental.svgOptimizerHelp': 'Memperkecil file SVG saat situs dibangun. Ditulis sebagai kode.',
} as const satisfies CatalogOf<MessageKey>;
