// Indonesian `settingsSource` strings (review changes and the code view in Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'Kode {file}',
  'settingsSource.readOnly': 'Hanya baca',
  'settingsSource.readOnlyHelp': 'Stacki tidak dapat menyimpan file ini dengan aman saat ini, jadi file hanya ditampilkan untuk dibaca.',
  'settingsSource.revert': 'Buang perubahan',
  'settingsSource.review.added': 'Baris ditambahkan',
  'settingsSource.review.creates': 'Membuat {file}',
  'settingsSource.review.edits': '{file}, mulai baris {line}',
  'settingsSource.review.more': { other: '{count} baris lagi' },
  'settingsSource.review.removed': 'Baris dihapus',
  'settingsSource.review.same': 'Tidak ada yang perlu diubah: file sudah berisi ini.',
  'settingsSource.save': 'Simpan',
} as const satisfies CatalogOf<MessageKey>;
