// Indonesian `cmsSheet` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSheet';

export const messages = {
  'cmsSheet.desktopOnly': 'Sheet diambil di Stacki Desktop. Buka situs ini di sana untuk menambah atau menyegarkannya.',
  'cmsSheet.link.credentials': 'Hapus nama pengguna dan kata sandi dari tautan. Hanya tautan publik yang berfungsi di sini.',
  'cmsSheet.link.empty': 'Tempel tautan ke Google Sheet atau file CSV.',
  'cmsSheet.link.lookalike': 'Alamat itu hanya mirip Google Sheets. Salin tautan dari Bagikan di Google Sheets.',
  'cmsSheet.link.notALink': 'Itu bukan alamat web yang lengkap. Periksa tautannya, lalu tempel lagi.',
  'cmsSheet.link.notASheet': 'Itu tautan Google, tetapi bukan ke sheet. Buka sheet-nya dan salin tautannya.',
  'cmsSheet.link.notHttps': 'Hanya tautan https:// yang berfungsi di sini.',
  'cmsSheet.link.privateAddress': 'Tautan itu mengarah ke komputer ini atau jaringan pribadi. Hanya tautan publik yang berfungsi di sini.',
  'cmsSheet.link.tooLong': 'Tautan itu terlalu panjang. Salin lagi dari Bagikan di Google Sheets.',
  'cmsSheet.link.unknownSheetLink': 'Stacki tidak mengenali tautan Google Sheets ini. Salin dari Bagikan di Google Sheets.',
  'cmsSheet.listing.notFetched': '{collection} belum diambil di komputer ini. Gunakan Segarkan.',
  'cmsSheet.menu.label': 'Opsi sheet',
  'cmsSheet.menu.openGoogle': 'Buka di Google Sheets',
  'cmsSheet.menu.openLink': 'Buka tautan',
  'cmsSheet.menu.replace': 'Ganti tautan…',
  'cmsSheet.notASheet': '{collection} bukan sumber sheet yang ditambahkan Stacki.',
  'cmsSheet.problem.movedAway': 'Tautan itu mengarahkan Stacki ke situs lain, jadi Stacki tidak mengikutinya.',
  'cmsSheet.problem.notFound': 'Google Sheets tidak dapat menemukan sheet ini. Periksa tautannya.',
  'cmsSheet.problem.notShared': 'Sheet ini belum dibagikan. Atur ke “Siapa saja yang memiliki link”.',
  'cmsSheet.problem.webPage': 'Tautan itu membuka halaman web, bukan file CSV.',
  'cmsSheet.refresh.desktopTip': 'Segarkan sheet ini di Stacki Desktop. Menampilkan salinan yang tersimpan di situs Anda.',
  'cmsSheet.refresh.staleTag': 'Belum diperbarui',
  'cmsSheet.refresh.wait': 'Baru saja disegarkan. Coba lagi dalam {seconds} dtk.',
  'cmsSheet.refusal.addresses': 'Beberapa baris di sheet ini tidak punya alamat halaman, atau memakai alamat yang sama. Perbaiki di sheet, lalu muat lagi.',
  'cmsSheet.refusal.columnsChanged': 'Kolom sheet ini tidak cocok. Muat lagi, atau gunakan sheet dengan kolom yang sama.',
  'cmsSheet.refusal.unreadable': 'Sheet ini tidak bisa dibaca sebagai tabel.',
  'cmsSheet.replace.confirm': 'Ganti tautan',
  'cmsSheet.replace.tip': 'Tautan baru harus punya kolom yang sama, supaya halaman Anda tetap menampilkan nilai yang benar.',
  'cmsSheet.replace.title': 'Ganti tautan untuk {collection}',
  'cmsSheet.settings.columnsInSheet': 'Kolom koleksi ini berasal dari sheet. Ubah di sana, lalu segarkan.',
  'cmsSheet.step.csvLink': 'File CSV di {host}',
  'cmsSheet.step.firstTab': 'Tab pertama',
  'cmsSheet.step.googleSheet': 'Google Sheet', // same
  'cmsSheet.step.link': 'Tautan',
  'cmsSheet.step.linkPlaceholder': 'Tempel tautan Google Sheets atau CSV',
  'cmsSheet.step.linkTip':
    'Bagikan sheet dengan akses “Siapa saja yang memiliki link”, atau publikasikan ke web, lalu tempel tautannya. Tautan CSV publik apa pun juga berfungsi. Hanya data publik: tanpa login, tanpa kunci.',
  'cmsSheet.step.load': 'Muat',
  'cmsSheet.step.loadAgain': 'Muat lagi',
  'cmsSheet.step.publishedSheet': 'Google Sheet yang dipublikasikan',
  'cmsSheet.step.snapshot': 'Simpan salinan di proyek',
  'cmsSheet.step.snapshotTip':
    'Menyimpan baris di {file}, jadi situs Anda tetap bisa dibangun saat sheet tidak bisa dijangkau. Stacki memperbarui salinan setiap kali menyegarkan.',
  'cmsSheet.step.tab': 'Tab {tab}', // same
  'cmsSheet.step.tabTip': 'Untuk memakai tab lain, buka di Google Sheets, lalu salin tautannya lagi.',
  'cmsSheet.undo.replace': 'Ganti tautan sheet',
} as const satisfies CatalogOf<MessageKey>;
