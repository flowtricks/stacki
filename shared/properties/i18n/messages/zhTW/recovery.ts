// Traditional Chinese (Taiwan) `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': '畫布',
  'recovery.pane.codeView': '程式碼檢視',
  'recovery.pane.leftPanel': '此面板',
  'recovery.pane.rightPanel': '此面板',
  'recovery.reason.loadFailed': '無法載入應用程式視窗（{description}，代碼 {code}）。',
  'recovery.reason.loopGuard': '已重新載入 {count} 次且持續失敗，因此 Stacki 停止嘗試。',
  'recovery.reason.renderError': '介面在繪製時當機：{message}',
  'recovery.reason.rendererGone': '應用程式視窗意外停止（{reason}）。',
  'recovery.screen.copied': '已複製',
  'recovery.screen.copyDetails': '複製詳細資訊',
  'recovery.screen.filesSafe': '磁碟上的專案檔案並未變更。',
  'recovery.screen.openProject': '開啟其他專案',
  'recovery.screen.reload': '重新載入',
  'recovery.screen.title': 'Stacki 需要復原',
} as const satisfies CatalogOf<MessageKey>;
