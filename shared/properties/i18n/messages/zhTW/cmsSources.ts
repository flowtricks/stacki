// Traditional Chinese `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '無法讀取 {collection}：{detail}',
  'cmsSources.backend.readOnly': '{collection} 在這裡是唯讀的。',
  'cmsSources.kind.codeLoader': '由程式碼產生',
  'cmsSources.kind.connectedCms': '已連接的 CMS',
  'cmsSources.kind.contentCollection': '集合',
  'cmsSources.kind.csvFile': '試算表檔案（CSV）',
  'cmsSources.kind.dataFile': '資料檔案',
  'cmsSources.kind.restApi': 'API（JSON 連結）',
  'cmsSources.kind.rssFeed': '部落格或新聞摘要（RSS）',
  'cmsSources.kind.sheetLink': 'Google Sheet 或 CSV 連結',
  'cmsSources.readOnly.builtByCode': '這些列由網站中的程式碼產生，因此無法在這裡修改。',
  'cmsSources.readOnly.differsFromBuild': '你的網站讀取此檔案的方式與 Stacki 不同，因此已關閉編輯，以確保每一列都安全。',
  'cmsSources.readOnly.label': '唯讀',
  'cmsSources.readOnly.parserFailed': '無法讀取此檔案：{detail}',
  'cmsSources.readOnly.refused': '此集合是唯讀的。',
  'cmsSources.readOnly.webSource': '這些列來自網路，請在原處修改。',
  'cmsSources.refresh.action': '重新整理',
  'cmsSources.refresh.done': '已是最新。',
  'cmsSources.refresh.failed': '無法更新，正在顯示上次的列。',
  'cmsSources.refresh.local': '這些列存放在你網站的檔案中。',
  'cmsSources.refresh.never': '尚未取得',
  'cmsSources.refresh.nothing': '無需重新整理。這些列存放在你網站的檔案中。',
  'cmsSources.refresh.running': '正在重新整理…',
  'cmsSources.refresh.stale': '無法更新，正在顯示 {time} 的資料。',
  'cmsSources.refresh.updated': '{time}更新',
  'cmsSources.skipped': {
    other: '有 {count} 列沒有 id 或 slug，或與其他列重複，因此你的網站會略過它們。',
  },
  'cmsSources.support.astroMissing': '請先安裝此網站的套件。',
  'cmsSources.support.needsAstro5': '需要 Astro 5 或更新版本。',
} as const satisfies CatalogOf<MessageKey>;
