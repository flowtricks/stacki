// Japanese `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': '閉じる',
  'configSection.cluster.bodyLimits': 'リクエストサイズの上限',
  'configSection.cluster.browserTargets': 'ブラウザーの対象',
  'configSection.cluster.buildOutput': 'ビルド出力',
  'configSection.cluster.building': 'ビルド',
  'configSection.cluster.codeBlocks': 'コードブロック',
  'configSection.cluster.dependencies': '依存関係',
  'configSection.cluster.devServer': '開発サーバー',
  'configSection.cluster.elsewhere': '他の画面で設定',
  'configSection.cluster.folders': 'フォルダー',
  'configSection.cluster.layoutFit': 'レイアウトとフィット',
  'configSection.cluster.plugins': 'プラグイン',
  'configSection.cluster.remoteImages': 'リモート画像',
  'configSection.done': '完了',
  'configSection.inSection': '{section}内',
  'configSection.more': 'その他のオプション',
  'configSection.pending': {
    other: '確認する変更 {count} 件',
  },
  'configSection.reset': 'セクションをリセット',
  'configSection.resetHelp': 'ここで設定したオプションをすべて Astro の既定値に戻します。保存する前に変更を確認できます。',
  'configSection.summary.code': '{label}はコードで設定済み',
  'configSection.summary.default': '既定',
  'configSection.summary.entries': {
    other: '{label}: {count} 件',
  },
  'configSection.summary.imageDomains': {
    other: '{count} 件のサイトからのリモート画像',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    other: '{count} 言語',
  },
  'configSection.summary.more': '他 {count} 件',
  'configSection.summary.off': '{label}はオフ',
  'configSection.summary.on': '{label}はオン',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': '一度に保存できる数を超える変更です。先に一部で「完了」を押し、残りはそのあとで。',
} as const satisfies CatalogOf<MessageKey>;
