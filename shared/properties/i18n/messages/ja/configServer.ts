// Japanese `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'フォームまたはアクションの最大リクエスト',
  'configServer.actionBodySizeHelp': 'フォームやアクションが、リクエスト時に作られるページへ送れるデータの最大量（バイト）です。既定は 1 MB です。',
  'configServer.allowedDomains': '許可する転送ホスト',
  'configServer.allowedDomainsHelp': 'サイトの手前にあるプロキシが、リクエストを転送するときに指定してよいホストです。コードで記述します。',
  'configServer.allowedHosts': '許可するプレビューのアドレス',
  'configServer.allowedHostsHelp': 'プレビューを開くのに使える別名です。mysite.test など。トンネルやプロキシから転送されるときに必要です。',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': '実行してよいスクリプトとスタイルをブラウザに伝えるポリシーを追加します。詳細なポリシーはコードで記述します。',
  'configServer.envSchemaHelp': 'サイトが必要とする環境変数を名前で表示します。型と値はコードと .env ファイルに残ります。',
  'configServer.headers': 'プレビューのヘッダー',
  'configServer.headersHelp': 'プレビューが各ページと一緒に送る追加の HTTP ヘッダーです。コードで記述します。',
  'configServer.islandBodySize': 'サーバーアイランドの最大リクエスト',
  'configServer.islandBodySizeHelp': 'サーバーアイランドが返せるデータの最大量（バイト）です。既定は 1 MB です。',
  'configServer.open': 'ブラウザのタブを開く',
  'configServer.openHelp': 'Astro 自身のサーバーが起動したときにブラウザを開きます。Stacki のプレビューでは不要です。',
  'configServer.toolbarPlacement': 'ツールバーの位置',
  'configServer.toolbarPlacement.center': '下中央',
  'configServer.toolbarPlacement.left': '左下',
  'configServer.toolbarPlacement.right': '右下',
  'configServer.toolbarPlacementHelp': 'プレビューで Astro のツールバーを置く場所です。',
  'configServer.validateSecrets': '起動時にシークレットを確認',
  'configServer.validateSecretsHelp': 'ページが使うときだけでなく、サイトの起動時にもシークレット変数があるか確認します。',
} as const satisfies CatalogOf<MessageKey>;
