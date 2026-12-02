// Indonesian `siteHosting` strings (Settings > Site, the Hosting rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteHosting';

export const messages = {
  'siteHosting.adapter.fromHost': 'Tempat Anda memublikasikan',
  'siteHosting.adapterOther': 'Adaptor ini bukan salah satu yang dipasang Stacki, jadi dibiarkan seperti yang ditulis. Ubah lewat kode.',
  'siteHosting.done.adapter': 'Adaptor hosting diatur ke {adapter}.',
  'siteHosting.done.adapterServer': '{adapter} ditambahkan. Halaman kini dibuat pada setiap kunjungan kecuali ditentukan lain.',
  'siteHosting.done.mode': 'Mode hosting diatur ke {mode}.',
  'siteHosting.done.noAdapter': 'Adaptor hosting dihapus.',
  'siteHosting.error.adapterOther': 'Adaptor situs ini bukan salah satu yang dipasang Stacki. Ubah lewat kode.',
  'siteHosting.error.changed': 'astro.config berubah sejak peninjauan ini. Pilih lagi untuk melihat yang terbaru.',
  'siteHosting.error.configCode': '{file} ditulis dengan cara yang tidak bisa diubah Stacki dengan aman. Ubah hosting lewat kode.',
  'siteHosting.error.install': 'Paket {package} tidak bisa dipasang, jadi tidak ada yang diubah.',
  'siteHosting.error.noConfig': 'Situs ini tidak punya file astro.config untuk diubah.',
  'siteHosting.error.remove': 'Paket {package} tidak bisa dihapus, jadi masih terpasang. Hapus di Paket.',
  'siteHosting.error.unchanged': 'Situs sudah diatur seperti itu.',
  'siteHosting.error.undo': 'Perubahan hosting itu tidak bisa diurungkan. astro.config mungkin sudah berubah sejak itu.',
  'siteHosting.error.write': 'astro.config tidak bisa ditulis, jadi tidak berubah.',
  'siteHosting.impact.needsPaths': 'Halaman-halaman ini butuh daftar alamatnya (getStaticPaths) sebelum bisa dibuat sekali:',
  'siteHosting.impact.serverStays': 'Halaman-halaman ini tetap dibuat pada setiap kunjungan, yang hanya berfungsi selama situs punya adaptor:',
  'siteHosting.impact.serverStops': 'Halaman-halaman ini dibuat pada setiap kunjungan dan akan berhenti berfungsi tanpa adaptor:',
  'siteHosting.impact.toServer': 'Halaman-halaman ini akan dibuat pada setiap kunjungan:',
  'siteHosting.impact.toStatic': 'Halaman-halaman ini akan dibuat sekali:',
  'siteHosting.review.install': 'Memasang paket {package}.',
  'siteHosting.review.remove': 'Hapus juga paket {package}',
  'siteHosting.review.removeHelp':
    'Tetap dipertahankan kecuali Anda mengaktifkan ini, kalau-kalau kode lain memakainya. Anda bisa menghapusnya nanti di Paket.',
  'siteHosting.review.undo': 'Urungkan mengembalikan astro.config.',
  'siteHosting.review.undoInstalled': 'Urungkan mengembalikan astro.config. Paketnya tetap terpasang.',
  'siteHosting.review.undoRemoved': 'Urungkan mengembalikan astro.config, tetapi tidak paket yang dihapus: tambahkan lagi di Paket.',
  'siteHosting.unavailable': 'Hosting diubah di Stacki Desktop.',
  'siteHosting.undo.adapter': 'Ubah adaptor hosting',
  'siteHosting.undo.mode': 'Ubah mode hosting',
} as const satisfies CatalogOf<MessageKey>;
