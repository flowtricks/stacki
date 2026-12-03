// Japanese `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'キャンバス',
  'recovery.pane.codeView': 'コードビュー',
  'recovery.pane.leftPanel': 'このパネル',
  'recovery.pane.rightPanel': 'このパネル',
  'recovery.reason.loadFailed': 'アプリウィンドウを読み込めませんでした（{description}、コード {code}）。',
  'recovery.reason.loopGuard': '{count} 回再読み込みしても失敗が続いたため、Stacki は再試行を停止しました。',
  'recovery.reason.renderError': '描画中にインターフェースがクラッシュしました：{message}',
  'recovery.reason.rendererGone': 'アプリウィンドウが予期せず停止しました（{reason}）。',
  'recovery.screen.copied': 'コピーしました',
  'recovery.screen.copyDetails': '詳細をコピー',
  'recovery.screen.filesSafe': 'ディスク上のプロジェクトファイルは変更されていません。',
  'recovery.screen.openProject': '別のプロジェクトを開く',
  'recovery.screen.reload': '再読み込み',
  'recovery.screen.title': 'Stacki の復旧が必要です',
} as const satisfies CatalogOf<MessageKey>;
