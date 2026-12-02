// Japanese `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection}を読み込めませんでした：{detail}',
  'cmsSources.backend.readOnly': '{collection}はここでは読み取り専用です。',
  'cmsSources.kind.codeLoader': 'コードで作成',
  'cmsSources.kind.connectedCms': '接続済みのCMS',
  'cmsSources.kind.contentCollection': 'コレクション',
  'cmsSources.kind.csvFile': 'スプレッドシートファイル（CSV）',
  'cmsSources.kind.dataFile': 'データファイル',
  'cmsSources.kind.restApi': 'API（JSONのリンク）',
  'cmsSources.kind.rssFeed': 'ブログやニュースのフィード（RSS）',
  'cmsSources.kind.sheetLink': 'Google SheetまたはCSVのリンク',
  'cmsSources.readOnly.builtByCode': 'これらの行はサイト内のコードで作られるため、ここでは変更できません。',
  'cmsSources.readOnly.differsFromBuild': 'お使いのサイトはこのファイルをStackiとは違う方法で読み込むため、すべての行を守るために編集をオフにしています。',
  'cmsSources.readOnly.label': '読み取り専用',
  'cmsSources.readOnly.parserFailed': 'このファイルを読み込めませんでした：{detail}',
  'cmsSources.readOnly.refused': 'このコレクションは読み取り専用です。',
  'cmsSources.readOnly.webSource': 'これらの行はウェブから取得しています。元の場所で変更してください。',
  'cmsSources.refresh.action': '更新',
  'cmsSources.refresh.done': '最新の状態です。',
  'cmsSources.refresh.failed': '更新できませんでした。前回の行を表示しています。',
  'cmsSources.refresh.local': 'これらの行はサイトのファイルにあります。',
  'cmsSources.refresh.never': 'まだ取得していません',
  'cmsSources.refresh.nothing': '更新するものはありません。これらの行はサイトのファイルにあります。',
  'cmsSources.refresh.running': '更新中…',
  'cmsSources.refresh.stale': '更新できませんでした。{time}のデータを表示しています。',
  'cmsSources.refresh.updated': '{time}に更新',
  'cmsSources.skipped': {
    other: '{count}行はidまたはslugがないか重複しているため、サイトでは除外されます。',
  },
  'cmsSources.support.astroMissing': '先にこのサイトのパッケージをインストールしてください。',
  'cmsSources.support.needsAstro5': 'Astro 5以降が必要です。',
} as const satisfies CatalogOf<MessageKey>;
