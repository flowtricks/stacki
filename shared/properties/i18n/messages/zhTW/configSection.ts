// Traditional Chinese `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': '關閉',
  'configSection.cluster.bodyLimits': '請求大小限制',
  'configSection.cluster.browserTargets': '瀏覽器目標',
  'configSection.cluster.buildOutput': '建置輸出',
  'configSection.cluster.building': '建置',
  'configSection.cluster.codeBlocks': '程式碼區塊',
  'configSection.cluster.dependencies': '相依套件',
  'configSection.cluster.devServer': '開發伺服器',
  'configSection.cluster.elsewhere': '在其他畫面設定',
  'configSection.cluster.folders': '資料夾',
  'configSection.cluster.layoutFit': '版面與適配',
  'configSection.cluster.plugins': '外掛程式',
  'configSection.cluster.remoteImages': '遠端圖片',
  'configSection.done': '完成',
  'configSection.inSection': '在 {section} 中',
  'configSection.more': '更多選項',
  'configSection.pending': {
    other: '{count} 項變更待檢視',
  },
  'configSection.reset': '重設此區段',
  'configSection.resetHelp': '將此處設定的每個選項還原為 Astro 的預設值。儲存前你可以先檢視這些變更。',
  'configSection.summary.code': '{label} 已在程式碼中設定',
  'configSection.summary.default': '預設',
  'configSection.summary.entries': {
    other: '{label}：{count} 項',
  },
  'configSection.summary.imageDomains': {
    other: '來自 {count} 個網站的遠端圖片',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    other: '{count} 種語言',
  },
  'configSection.summary.more': '另外 {count} 項',
  'configSection.summary.off': '{label}已關閉',
  'configSection.summary.on': '{label}已開啟',
  'configSection.summary.value': '{label}：{value}',
  'configSection.tooMany': '變更數量超過一次儲存所能容納的上限。請先對其中一部分點選「完成」，再處理其餘部分。',
} as const satisfies CatalogOf<MessageKey>;
