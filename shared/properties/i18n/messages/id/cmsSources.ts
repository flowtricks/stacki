// Indonesian `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection} tidak bisa dibaca: {detail}',
  'cmsSources.backend.readOnly': '{collection} hanya bisa dibaca di sini.',
  'cmsSources.kind.codeLoader': 'Dibuat oleh kode',
  'cmsSources.kind.connectedCms': 'CMS terhubung',
  'cmsSources.kind.contentCollection': 'Koleksi',
  'cmsSources.kind.csvFile': 'File spreadsheet (CSV)',
  'cmsSources.kind.dataFile': 'File data',
  'cmsSources.kind.restApi': 'API (tautan JSON)',
  'cmsSources.kind.rssFeed': 'Feed blog atau berita (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet atau tautan CSV',
  'cmsSources.readOnly.builtByCode': 'Baris ini dibuat oleh kode di situs ini, jadi tidak bisa diubah di sini.',
  'cmsSources.readOnly.differsFromBuild': 'Situs Anda membaca file ini dengan cara berbeda dari Stacki, jadi pengeditan dimatikan agar semua baris tetap aman.',
  'cmsSources.readOnly.label': 'Hanya baca',
  'cmsSources.readOnly.parserFailed': 'File ini tidak bisa dibaca: {detail}',
  'cmsSources.readOnly.refused': 'Koleksi ini hanya bisa dibaca.',
  'cmsSources.readOnly.webSource': 'Baris ini berasal dari web. Ubah di tempat asalnya.',
  'cmsSources.refresh.action': 'Segarkan',
  'cmsSources.refresh.done': 'Sudah terbaru.',
  'cmsSources.refresh.failed': 'Tidak bisa memperbarui. Menampilkan baris terakhir.',
  'cmsSources.refresh.local': 'Baris ini ada di file situs Anda.',
  'cmsSources.refresh.never': 'Belum diambil',
  'cmsSources.refresh.nothing': 'Tidak ada yang perlu disegarkan. Baris ini ada di file situs Anda.',
  'cmsSources.refresh.running': 'Menyegarkan…',
  'cmsSources.refresh.stale': 'Tidak bisa memperbarui. Menampilkan data dari {time}.',
  'cmsSources.refresh.updated': 'Diperbarui {time}',
  'cmsSources.skipped': {
    other: '{count} baris tidak punya id atau slug, atau mengulanginya, jadi situs Anda melewatinya.',
  },
  'cmsSources.support.astroMissing': 'Pasang paket situs ini terlebih dahulu.',
  'cmsSources.support.needsAstro5': 'Perlu Astro 5 atau lebih baru.',
} as const satisfies CatalogOf<MessageKey>;
