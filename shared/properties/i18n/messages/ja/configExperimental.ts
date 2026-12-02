// Japanese `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools ワークスペース',
  'configExperimental.chromeDevtoolsHelp': 'プレビュー中に、Chrome の開発者ツールでの編集をプロジェクトのファイルへ直接保存できるようにします。',
  'configExperimental.clientPrerender': 'リンク先ページをプリレンダリング',
  'configExperimental.clientPrerenderHelp': '対応ブラウザが、プリフェッチしたページを先に完全に読み込むため、すぐに開きます。プリフェッチと併用します。',
  'configExperimental.collectionStorage': 'コンテンツストアのファイル',
  'configExperimental.collectionStorage.chunked': '複数に分割',
  'configExperimental.collectionStorage.single': '1 つのファイル',
  'configExperimental.collectionStorageHelp': 'とても大きなコンテンツストアを小さなファイルに分割します。ファイルサイズに制限があるホスト向けです。',
  'configExperimental.contentIntellisense': 'コンテンツエディタのヒント',
  'configExperimental.contentIntellisenseHelp': 'Markdown などのコンテンツファイルを書くとき、コードエディタがフィールドを提案します。',
  'configExperimental.incrementalBuild': '増分ビルド',
  'configExperimental.incrementalBuildHelp': '前回のビルド以降にデータとコードが変わっていないページをスキップします。',
  'configExperimental.legacyCollections': '旧式のコンテンツコレクション',
  'configExperimental.legacyCollectionsHelp': 'Astro 4 向けに書かれたコンテンツコレクションを、移行する間も動かし続けます。',
  'configExperimental.parallelPrerender': '複数コアでビルド',
  'configExperimental.parallelPrerenderHelp': '複数の CPU コアでページを同時にビルドします。大きなサイトでは速くなりますが、メモリを多く使います。',
  'configExperimental.redirectPage': '独自のリダイレクトページ',
  'configExperimental.redirectPageHelp': 'リダイレクトが作るページに、独自の src/pages/3xx.astro を使います。',
  'configExperimental.svgOptimizer': 'SVG 最適化',
  'configExperimental.svgOptimizerHelp': 'サイトのビルド時に SVG ファイルを小さくします。コードで記述します。',
} as const satisfies CatalogOf<MessageKey>;
