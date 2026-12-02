// Japanese `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': '投稿ID',
  'cmsFeed.idFrom.link': '投稿のリンク',
  'cmsFeed.idFrom.title': '投稿のタイトル',
  'cmsFeed.menu.open': 'ブラウザでフィードを開く',
  'cmsFeed.menu.replace': 'リンクを置き換え…',
  'cmsFeed.notFeedSource': '{collection}はフィードのソースではありません。',
  'cmsFeed.pageWithoutFeed': 'このページにはフィードが指定されていません。代わりにフィード自体のアドレスを貼り付けてください。',
  'cmsFeed.problem.badCharacter': 'このフィードには、フィードで使えない文字が含まれています（{line}行目、{column}列目）。',
  'cmsFeed.problem.declarations': 'このフィードは独自のエンティティを宣言しています。安全のため、Stackiは読み込みません。',
  'cmsFeed.problem.malformed': 'このフィードのマークアップに誤りがあります（{line}行目、{column}列目）。',
  'cmsFeed.problem.notFeed': 'このリンクはファイルを開きますが、RSSやAtomのフィードではありません。',
  'cmsFeed.problem.notUtf8': 'このフィードは有効なUTF-8テキストではありません。',
  'cmsFeed.problem.otherEncoding': 'このフィードはUTF-8テキストで保存されていません。管理者にUTF-8で公開してもらってください。',
  'cmsFeed.problem.tooBig': 'このフィードは構造が大きすぎて、安全に読み込めません（{line}行目、{column}列目）。',
  'cmsFeed.problem.tooLarge': 'このフィードは5 MBを超えています。',
  'cmsFeed.problem.tooManyItems': 'このフィードには1,000件を超える投稿があります。',
  'cmsFeed.refresh.done': {
    other: 'フィードを更新しました：{count}件の投稿。',
  },
  'cmsFeed.remove.tip': '保存済みの投稿のコピーも削除されます。元に戻すと、すべて復元されます。',
  'cmsFeed.replace.action': '置き換え',
  'cmsFeed.replace.title': 'フィードのリンクを置き換え',
  'cmsFeed.step.address': 'フィードまたはウェブサイトのアドレス',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'フィード',
  'cmsFeed.step.chooseTip': 'このウェブサイトには{count}件のフィードがあります。1つ選んでください。',
  'cmsFeed.step.find': 'フィードを探す',
  'cmsFeed.step.idFrom': 'ページのアドレスの取得元',
  'cmsFeed.step.itemsMax': '保持する投稿数',
  'cmsFeed.step.itemsMaxTip': '新しい投稿から最大200件です。',
  'cmsFeed.step.plainTextTip': '投稿はプレーンテキストで保持され、書式は除かれます。',
  'cmsFeed.step.postCount': {
    other: '{count}件の投稿',
  },
  'cmsFeed.step.preview': '{title}の最初の投稿',
  'cmsFeed.step.snapshot': 'サイトにコピーを保存',
  'cmsFeed.step.snapshotTip': 'サイトのビルド時にフィードへ接続できない場合は、この保存済みのコピーが使われます。',
  'cmsFeed.step.suggested': 'おすすめ',
  'cmsFeed.undo.replace': 'フィードのリンクを置き換え',
} as const satisfies CatalogOf<MessageKey>;
