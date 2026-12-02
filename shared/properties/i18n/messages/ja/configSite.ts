// Japanese `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.adapterHelp': 'サイトをホスト上で動かすパッケージです。公開するときに設定されます。',
  'configSite.buildAssets': 'アセットフォルダ名',
  'configSite.buildAssetsHelp': 'ビルドされたスタイルとスクリプトを置くフォルダです。_astro など。ホストが別の名前を必要とするときだけ変更してください。',
  'configSite.buildConcurrency': '同時にビルドするページ数',
  'configSite.buildConcurrencyHelp': '並行してビルドするページの数です。ビルドが遅く、コンピュータのメモリに余裕がある場合を除き、1 のままにしてください。',
  'configSite.buildRedirects': 'リダイレクトページをビルド',
  'configSite.buildRedirectsHelp':
    'サイトのビルド時に、リダイレクトごとに小さなページを作ります。ホストがリダイレクトを自前で処理する場合はオフにしてください。',
  'configSite.cacheDir': 'キャッシュフォルダ',
  'configSite.cacheDirHelp': '次のビルドを速くするため、Astro がビルド間でファイルを保存する場所です。',
  'configSite.compressHtml': 'HTML を圧縮',
  'configSite.compressHtml.jsx': '単語間のスペースを残す',
  'configSite.compressHtmlHelp': 'ページの HTML から余分なスペースを取り除き、少し速く読み込まれるようにします。',
  'configSite.integrationsHelp': 'サイトマップや React のように、Astro を拡張するアドオンです。',
  'configSite.outDir': 'ビルドフォルダ',
  'configSite.outDirHelp': 'ビルドされたサイトの保存先です。./dist など。これが公開されます。',
  'configSite.outputHelp': 'ページを事前にビルドするか、訪問時に作るかを決めます。サイトの公開方法によって設定されます。',
  'configSite.prerenderConflict': '2 つのページが同じアドレスのとき',
  'configSite.prerenderConflict.error': 'ビルドを止める',
  'configSite.prerenderConflict.ignore': '無視する',
  'configSite.prerenderConflict.warn': '警告して続ける',
  'configSite.prerenderConflictHelp': 'ビルドされたページと、リクエスト時に作られるページが同じアドレスのときの動作です。',
  'configSite.publicDir': '公開フォルダ',
  'configSite.publicDirHelp': 'ここのファイルはそのままサイトにコピーされます。favicon.ico や robots.txt など。',
  'configSite.redirectsHelp': '訪問者を別のページへ送るアドレスです。',
  'configSite.root': 'プロジェクトフォルダ',
  'configSite.rootHelp': 'Astro がプロジェクトとして扱うフォルダです。Stacki はプロジェクトを自身のフォルダから開きます。',
  'configSite.scopedStyleStrategy': 'コンポーネントスタイルの方式',
  'configSite.scopedStyleStrategy.attribute': 'データ属性',
  'configSite.scopedStyleStrategy.class': 'クラス名',
  'configSite.scopedStyleStrategy.where': '優先度の低いセレクタ',
  'configSite.scopedStyleStrategyHelp':
    'Astro がコンポーネントのスタイルをそのコンポーネントに限定する方法です。スタイルが思わぬ形で上書きされる場合だけ変更してください。',
  'configSite.srcDir': 'ソースフォルダ',
  'configSite.srcDirHelp': 'ページ、コンポーネント、レイアウトを置く場所です。./src など。',
} as const satisfies CatalogOf<MessageKey>;
