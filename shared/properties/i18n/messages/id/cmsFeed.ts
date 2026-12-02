// Indonesian `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'ID postingan',
  'cmsFeed.idFrom.link': 'Tautan postingan',
  'cmsFeed.idFrom.title': 'Judul postingan',
  'cmsFeed.menu.open': 'Buka feed di browser',
  'cmsFeed.menu.replace': 'Ganti tautan…',
  'cmsFeed.notFeedSource': '{collection} bukan sumber feed.',
  'cmsFeed.pageWithoutFeed': 'Halaman itu tidak menyebutkan feed. Tempel alamat feed-nya langsung.',
  'cmsFeed.problem.badCharacter': 'Feed ini berisi karakter yang tidak diizinkan dalam feed (baris {line}, kolom {column}).',
  'cmsFeed.problem.declarations': 'Feed ini mendeklarasikan entitasnya sendiri, yang tidak dibaca Stacki demi keamanan.',
  'cmsFeed.problem.malformed': 'Feed ini memiliki kesalahan pada markup-nya (baris {line}, kolom {column}).',
  'cmsFeed.problem.notFeed': 'Tautan itu membuka sebuah file, tetapi bukan feed RSS atau Atom.',
  'cmsFeed.problem.notUtf8': 'Feed ini bukan teks UTF-8 yang valid.',
  'cmsFeed.problem.otherEncoding': 'Feed ini tidak disimpan sebagai teks UTF-8. Minta pemiliknya menerbitkannya dalam UTF-8.',
  'cmsFeed.problem.tooBig': 'Struktur feed ini terlalu besar untuk dibaca dengan aman (baris {line}, kolom {column}).',
  'cmsFeed.problem.tooLarge': 'Feed ini lebih besar dari 5 MB.',
  'cmsFeed.problem.tooManyItems': 'Feed ini memiliki lebih dari 1.000 postingan.',
  'cmsFeed.refresh.done': {
    other: 'Feed diperbarui: {count} postingan.',
  },
  'cmsFeed.remove.tip': 'Salinan postingan yang tersimpan ikut terhapus. Urungkan mengembalikan semuanya.',
  'cmsFeed.replace.action': 'Ganti',
  'cmsFeed.replace.title': 'Ganti tautan feed',
  'cmsFeed.step.address': 'Alamat feed atau situs web',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'Feed', // same
  'cmsFeed.step.chooseTip': 'Situs web ini menawarkan {count} feed. Pilih salah satu.',
  'cmsFeed.step.find': 'Cari feed',
  'cmsFeed.step.idFrom': 'Alamat halaman dari',
  'cmsFeed.step.itemsMax': 'Postingan yang disimpan',
  'cmsFeed.step.itemsMaxTip': 'Postingan terbaru, maksimal 200.',
  'cmsFeed.step.plainTextTip': 'Postingan disimpan sebagai teks biasa: formatnya dihilangkan.',
  'cmsFeed.step.postCount': {
    other: '{count} postingan',
  },
  'cmsFeed.step.preview': 'Postingan pertama dari {title}',
  'cmsFeed.step.snapshot': 'Simpan salinan di situs',
  'cmsFeed.step.snapshotTip': 'Jika feed tidak bisa dijangkau saat situs dibangun, salinan tersimpan ini yang dipakai.',
  'cmsFeed.step.suggested': 'Disarankan',
  'cmsFeed.undo.replace': 'Ganti tautan feed',
} as const satisfies CatalogOf<MessageKey>;
