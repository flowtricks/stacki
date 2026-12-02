// Indonesian `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'Permintaan formulir atau aksi terbesar',
  'configServer.actionBodySizeHelp':
    'Data terbanyak, dalam byte, yang boleh dikirim formulir atau aksi ke halaman yang dibuat sesuai permintaan. Bawaannya 1 MB.',
  'configServer.allowedDomains': 'Host penerusan yang diizinkan',
  'configServer.allowedDomainsHelp': 'Host yang boleh disebut proxy di depan situs Anda saat meneruskan permintaan. Ditulis sebagai kode.',
  'configServer.allowedHosts': 'Alamat pratinjau yang diizinkan',
  'configServer.allowedHostsHelp':
    'Nama lain yang boleh dipakai untuk membuka pratinjau, seperti mysite.test. Diperlukan saat terowongan atau proxy meneruskan ke sana.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'Menambahkan kebijakan yang memberi tahu browser skrip dan gaya mana yang boleh berjalan. Kebijakan terperinci ditulis sebagai kode.',
  'configServer.envSchemaHelp': 'Variabel lingkungan yang diharapkan situs Anda, berdasarkan nama. Tipe dan nilainya tetap di kode dan file .env.',
  'configServer.headers': 'Header pratinjau',
  'configServer.headersHelp': 'Header HTTP tambahan yang dikirim pratinjau bersama setiap halaman. Ditulis sebagai kode.',
  'configServer.islandBodySize': 'Permintaan server island terbesar',
  'configServer.islandBodySizeHelp': 'Data terbanyak, dalam byte, yang boleh dikirim balik server island. Bawaannya 1 MB.',
  'configServer.open': 'Buka tab browser',
  'configServer.openHelp': 'Membuka browser Anda saat server Astro sendiri mulai. Pratinjau Stacki tidak memerlukannya.',
  'configServer.toolbarPlacement': 'Posisi bilah alat',
  'configServer.toolbarPlacement.center': 'Bawah tengah',
  'configServer.toolbarPlacement.left': 'Bawah kiri',
  'configServer.toolbarPlacement.right': 'Bawah kanan',
  'configServer.toolbarPlacementHelp': 'Di mana bilah alat Astro berada di pratinjau.',
  'configServer.validateSecrets': 'Periksa rahasia saat mulai',
  'configServer.validateSecretsHelp': 'Memeriksa bahwa variabel rahasia ada saat situs mulai, bukan hanya saat halaman memakainya.',
} as const satisfies CatalogOf<MessageKey>;
