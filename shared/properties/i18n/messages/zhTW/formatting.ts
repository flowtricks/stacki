// Traditional Chinese (Taiwan) `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': '為 Prettier 加入 Astro 支援',
  'formatting.astro.added': 'Prettier 現在可以格式化 .astro 檔案。',
  'formatting.astro.adding': '正在為 Prettier 加入 Astro 支援…',
  'formatting.astro.copy': '複製這些行',
  'formatting.astro.failed': 'Stacki 無法為 Prettier 加入 Astro 支援。',
  'formatting.astro.failedDetail': 'Stacki 無法為 Prettier 加入 Astro 支援：{detail}',
  'formatting.astro.manualBody': '此 Prettier 設定以程式碼撰寫，因此由你自行修改。請將這些行加入其中，然後重新格式化。',
  'formatting.astro.manualTitle': '將這些行加入 {file}',
  'formatting.choice.none': '無格式化工具',
  'formatting.choice.notInstalled': '此專案中未安裝',
  'formatting.choice.project': '來自此專案',
  'formatting.choice.projectDetected': '來自此專案 ({formatter})',
  'formatting.choice.projectNothing': '來自此專案 (找不到)',
  'formatting.create.label': '格式化工具',
  'formatting.formatterFallback': '格式化工具',
  'formatting.reason.astroSupport': 'Prettier 需要其 Astro 外掛程式才能格式化 .astro 檔案。',
  'formatting.reason.notInstalled': '{formatter} 未安裝在此專案中。請安裝後再試。',
  'formatting.reason.other': '此專案使用 {formatter} 格式化，Stacki 暫時無法執行它。',
  'formatting.reason.setting': '此專案已在 設定 > 編輯器設定 中關閉格式化。',
  'formatting.settings.formatter.info': '使用此專案中安裝的格式化工具及其自身設定來格式化程式碼。快捷鍵：{shortcut}。',
  'formatting.settings.formatter.label': '格式化工具',
  'formatting.settings.saveFailed': 'Stacki 無法儲存格式化工具設定。',
  'formatting.settings.unreadable': '無法讀取專案的格式化工具設定，因此使用預設值。在此處變更將取代它。',
} as const satisfies CatalogOf<MessageKey>;
