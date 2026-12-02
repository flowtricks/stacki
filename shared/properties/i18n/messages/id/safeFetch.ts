// Indonesian `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'Itu bukan alamat web yang lengkap. Periksa tautannya, lalu tempel lagi.',
  'safeFetch.badContentType.other': 'Tautan itu tidak mengembalikan jenis data yang diharapkan Stacki.',
  'safeFetch.badContentType.webPage': 'Tautan itu membuka halaman web, bukan file data.',
  'safeFetch.badHeader': 'Kunci untuk tautan ini berisi karakter yang tidak bisa dikirim. Periksa nilainya di Pengaturan.',
  'safeFetch.badRedirect': 'Tautan itu mengarahkan Stacki ke tempat yang tidak akan diikutinya. Gunakan alamat akhirnya saja.',
  'safeFetch.badResponse': 'Situs web itu mengirim balasan yang tidak bisa dibaca Stacki.',
  'safeFetch.blockedAddress': 'Tautan itu mengarah ke komputer ini atau jaringan pribadi, jadi Stacki tidak akan membukanya.',
  'safeFetch.blockedPort': 'Stacki hanya membuka tautan di port aman standar, atau di port di atas 1023.',
  'safeFetch.blockedScheme': 'Stacki hanya membuka tautan aman yang diawali https://.',
  'safeFetch.busy': 'Stacki sedang mengambil terlalu banyak sekaligus. Coba lagi sebentar lagi.',
  'safeFetch.connectFailure': 'Tidak bisa menjangkau situs web itu. Periksa tautannya, dan pastikan komputer ini online.',
  'safeFetch.credentialsInAddress': 'Hapus nama pengguna dan kata sandi dari tautan. Kirim kunci sebagai header.',
  'safeFetch.dnsFailure': 'Stacki tidak menemukan situs web itu. Periksa tautannya kalau ada salah ketik.',
  'safeFetch.httpStatus': 'Situs web itu menjawab dengan error ({status}).',
  'safeFetch.rateLimited': 'Stacki terlalu sering meminta ke situs web itu. Coba lagi sebentar lagi.',
  'safeFetch.timeout': 'Situs web itu tidak menjawab dalam {seconds} detik.',
  'safeFetch.tlsFailure': 'Sertifikat keamanan situs web itu tidak bisa diperiksa, jadi Stacki tidak membukanya.',
  'safeFetch.tooLarge': 'Balasan itu lebih besar dari {size}, melebihi batas baca Stacki.',
  'safeFetch.tooManyRedirects': 'Tautan itu mengalihkan terlalu sering.',
} as const satisfies CatalogOf<MessageKey>;
