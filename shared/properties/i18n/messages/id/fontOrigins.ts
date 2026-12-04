// Indonesian `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'Tampilkan font-fontnya',
  'fontOrigins.adobe.notFound': 'Adobe Fonts tidak punya proyek web yang diterbitkan dengan ID ini. Periksa ID-nya, lalu terbitkan proyek di fonts.adobe.com.',
  'fontOrigins.adobe.project': 'ID proyek web',
  'fontOrigins.adobe.projectHelp':
    'Di fonts.adobe.com, buka My Adobe Fonts, lalu Web Projects. ID-nya adalah kode pendek yang tampil di proyekmu. Ini bukan kata sandi: setiap halaman yang memakai proyek itu menampilkannya. Stacki tidak pernah meminta kata sandi Adobe-mu.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki tidak bisa membaca penyedia ini, jadi membiarkannya seperti yang tertulis. Ubah di kode.',
  'fontOrigins.draft.package': 'Pilih paket asal font ini.',
  'fontOrigins.draft.project': 'Ketik ID proyek web Adobe Fonts-mu.',
  'fontOrigins.freeCommercial': 'Gratis untuk penggunaan komersial',
  'fontOrigins.fromProvider': 'Dari {provider}',
  'fontOrigins.package.add': 'Tambah paket…',
  'fontOrigins.package.choose': 'Pilih paket',
  'fontOrigins.package.chooseFamily': 'Pilih font',
  'fontOrigins.package.family': 'Font', // same
  'fontOrigins.package.familyHelp': 'Font yang dideklarasikan oleh stylesheet paket.',
  'fontOrigins.package.none': 'Belum ada paket font di proyek ini.',
  'fontOrigins.package.notInstalled': 'Ada di package.json, belum diinstal',
  'fontOrigins.package.package': 'Paket',
  'fontOrigins.package.packageHelp': 'Paket font yang dicantumkan proyekmu di package.json. Saat situs dibangun, Astro membaca file font dari paket.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'Mungkin tidak didukung',
  'fontOrigins.support.missing': '{name} tidak ada di font ini, jadi tidak berpengaruh.',
  'fontOrigins.support.remove': 'Hapus {name}',
  'fontOrigins.support.unknown': 'Tidak bisa memeriksa apa yang didukung font ini.',
} as const satisfies CatalogOf<MessageKey>;
