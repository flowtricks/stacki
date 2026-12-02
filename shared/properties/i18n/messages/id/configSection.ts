// Indonesian `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'Tutup',
  'configSection.cluster.bodyLimits': 'Batas ukuran permintaan',
  'configSection.cluster.browserTargets': 'Target browser',
  'configSection.cluster.buildOutput': 'Output build',
  'configSection.cluster.building': 'Build',
  'configSection.cluster.codeBlocks': 'Blok kode',
  'configSection.cluster.dependencies': 'Dependensi',
  'configSection.cluster.devServer': 'Dev server', // same
  'configSection.cluster.elsewhere': 'Diatur di layar lain',
  'configSection.cluster.folders': 'Folder',
  'configSection.cluster.layoutFit': 'Tata letak dan penyesuaian',
  'configSection.cluster.plugins': 'Plugin',
  'configSection.cluster.remoteImages': 'Gambar jarak jauh',
  'configSection.done': 'Selesai',
  'configSection.inSection': 'Di {section}',
  'configSection.more': 'Opsi lainnya',
  'configSection.pending': {
    other: '{count} perubahan untuk ditinjau',
  },
  'configSection.reset': 'Setel ulang bagian',
  'configSection.resetHelp': 'Mengembalikan setiap opsi yang diatur di sini ke default Astro. Anda meninjau perubahan sebelum disimpan.',
  'configSection.summary.code': '{label} diatur di kode',
  'configSection.summary.default': 'Default', // same
  'configSection.summary.entries': {
    other: '{label}: {count} entri',
  },
  'configSection.summary.imageDomains': {
    other: 'Gambar jarak jauh dari {count} situs',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    other: '{count} bahasa',
  },
  'configSection.summary.more': '+{count} lagi',
  'configSection.summary.off': '{label} mati',
  'configSection.summary.on': '{label} aktif',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'Perubahan ini lebih banyak daripada yang muat dalam satu kali simpan. Tekan Selesai untuk sebagian dulu, lalu sisanya.',
} as const satisfies CatalogOf<MessageKey>;
