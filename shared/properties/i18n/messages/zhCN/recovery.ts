// Simplified Chinese `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': '画布',
  'recovery.pane.codeView': '代码视图',
  'recovery.pane.leftPanel': '此面板',
  'recovery.pane.rightPanel': '此面板',
  'recovery.reason.loadFailed': '应用窗口无法加载（{description}，代码 {code}）。',
  'recovery.reason.loopGuard': '已重新加载 {count} 次仍然失败，Stacki 已停止尝试。',
  'recovery.reason.renderError': '界面在绘制时崩溃：{message}',
  'recovery.reason.rendererGone': '应用窗口意外停止（{reason}）。',
  'recovery.screen.copied': '已复制',
  'recovery.screen.copyDetails': '复制详细信息',
  'recovery.screen.filesSafe': '磁盘上的项目文件未被更改。',
  'recovery.screen.openProject': '打开其他项目',
  'recovery.screen.reload': '重新加载',
  'recovery.screen.title': 'Stacki 需要恢复',
} as const satisfies CatalogOf<MessageKey>;
