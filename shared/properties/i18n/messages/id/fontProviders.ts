// Indonesian `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'Tampilkan font-fontnya',
  'fontProviders.adobe.notFound':
    'Adobe Fonts tidak punya proyek web yang diterbitkan dengan ID ini. Periksa ID-nya, lalu terbitkan proyek di fonts.adobe.com.',
  'fontProviders.adobe.project': 'ID proyek web',
  'fontProviders.adobe.projectHelp':
    'Di fonts.adobe.com, buka My Adobe Fonts, lalu Web Projects. ID-nya adalah kode pendek yang tampil di proyekmu. Ini bukan kata sandi: setiap halaman yang memakai proyek itu menampilkannya. Stacki tidak pernah meminta kata sandi Adobe-mu.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki tidak bisa membaca penyedia ini, jadi membiarkannya seperti yang tertulis. Ubah di kode.',
  'fontProviders.draft.package': 'Pilih paket asal font ini.',
  'fontProviders.draft.project': 'Ketik ID proyek web Adobe Fonts-mu.',
  'fontProviders.freeCommercial': 'Gratis untuk penggunaan komersial',
  'fontProviders.fromProvider': 'Dari {provider}',
  'fontProviders.package.add': 'Tambah paket…',
  'fontProviders.package.choose': 'Pilih paket',
  'fontProviders.package.chooseFamily': 'Pilih font',
  'fontProviders.package.family': 'Font', // same
  'fontProviders.package.familyHelp': 'Font yang dideklarasikan oleh stylesheet paket.',
  'fontProviders.package.none': 'Belum ada paket font di proyek ini.',
  'fontProviders.package.notInstalled': 'Ada di package.json, belum diinstal',
  'fontProviders.package.package': 'Paket',
  'fontProviders.package.packageHelp': 'Paket font yang dicantumkan proyekmu di package.json. Saat situs dibangun, Astro membaca file font dari paket.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'Mungkin tidak didukung',
  'fontProviders.support.missing': '{name} tidak ada di font ini, jadi tidak berpengaruh.',
  'fontProviders.support.remove': 'Hapus {name}',
  'fontProviders.support.unknown': 'Tidak bisa memeriksa apa yang didukung font ini.',
} as const satisfies CatalogOf<MessageKey>;
