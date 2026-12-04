// Indonesian `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Tambahkan dukungan Astro ke Prettier',
  'formatting.astro.added': 'Prettier kini memformat file .astro.',
  'formatting.astro.adding': 'Menambahkan dukungan Astro ke Prettier…',
  'formatting.astro.copy': 'Salin baris',
  'formatting.astro.failed': 'Stacki tidak dapat menambahkan dukungan Astro ke Prettier.',
  'formatting.astro.failedDetail': 'Stacki tidak dapat menambahkan dukungan Astro ke Prettier: {detail}',
  'formatting.astro.manualBody':
    'Konfigurasi Prettier ini ditulis sebagai kode, jadi Stacki menyerahkannya kepada Anda. Tambahkan baris ini ke dalamnya, lalu format lagi.',
  'formatting.astro.manualTitle': 'Tambahkan baris ini ke {file}',
  'formatting.choice.none': 'Tanpa formatter',
  'formatting.choice.notInstalled': 'Belum terpasang di proyek ini',
  'formatting.choice.project': 'Dari proyek ini',
  'formatting.choice.projectDetected': 'Dari proyek ini ({formatter})',
  'formatting.choice.projectNothing': 'Dari proyek ini (tidak ditemukan)',
  'formatting.create.label': 'Formatter', // same
  'formatting.formatterFallback': 'Formatter',
  'formatting.reason.astroSupport': 'Prettier memerlukan plugin Astro-nya untuk memformat file .astro.',
  'formatting.reason.notInstalled': '{formatter} belum terpasang di proyek ini. Pasang, lalu coba lagi.',
  'formatting.reason.other': 'Proyek ini diformat dengan {formatter}, yang belum dapat dijalankan Stacki.',
  'formatting.reason.setting': 'Pemformatan dimatikan untuk proyek ini di Pengaturan > Pengaturan editor.',
  'formatting.settings.formatter.info': 'Memformat kode dengan formatter yang terpasang di proyek ini, memakai pengaturannya sendiri. Pintasan: {shortcut}.',
  'formatting.settings.formatter.label': 'Formatter', // same
  'formatting.settings.saveFailed': 'Stacki tidak dapat menyimpan pengaturan formatter.',
  'formatting.settings.unreadable': 'Pengaturan formatter proyek tidak dapat dibaca, jadi nilai bawaan dipakai. Perubahan di sini akan menggantinya.',
} as const satisfies CatalogOf<MessageKey>;
