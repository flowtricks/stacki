// Traditional Chinese `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools 工作區',
  'configExperimental.chromeDevtoolsHelp': '預覽時，讓 Chrome 開發人員工具把修改直接儲存到你的專案檔案。',
  'configExperimental.clientPrerender': '預先轉譯連結的頁面',
  'configExperimental.clientPrerenderHelp': '受支援的瀏覽器會提前完整載入已預先擷取的頁面，因此能立即開啟。與「預先擷取」搭配使用。',
  'configExperimental.collectionStorage': '內容儲存庫檔案',
  'configExperimental.collectionStorage.chunked': '分成多個部分',
  'configExperimental.collectionStorage.single': '單一檔案',
  'configExperimental.collectionStorageHelp': '把很大的內容儲存庫拆成較小的檔案，適用於限制檔案大小的主機。',
  'configExperimental.contentIntellisense': '內容編輯器提示',
  'configExperimental.contentIntellisenseHelp': '撰寫 Markdown 等內容檔案時，程式碼編輯器會提示欄位。',
  'configExperimental.incrementalBuild': '增量建置',
  'configExperimental.incrementalBuildHelp': '跳過自上次建置以來資料和程式碼都沒有變化的頁面。',
  'configExperimental.legacyCollections': '舊版內容集合',
  'configExperimental.legacyCollectionsHelp': '在你遷移期間，讓為 Astro 4 撰寫的內容集合繼續可用。',
  'configExperimental.parallelPrerender': '多核心建置',
  'configExperimental.parallelPrerenderHelp': '同時在多個 CPU 核心上建置頁面。大型網站更快，但會佔用更多記憶體。',
  'configExperimental.redirectPage': '自訂重新導向頁面',
  'configExperimental.redirectPageHelp': '重新導向產生的頁面使用你自己的 src/pages/3xx.astro。',
  'configExperimental.svgOptimizer': 'SVG 最佳化工具',
  'configExperimental.svgOptimizerHelp': '建置網站時讓 SVG 檔案更小。以程式碼撰寫。',
} as const satisfies CatalogOf<MessageKey>;
