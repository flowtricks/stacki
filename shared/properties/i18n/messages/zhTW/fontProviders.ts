// Traditional Chinese (Taiwan) `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': '顯示其字型',
  'fontProviders.adobe.notFound': 'Adobe Fonts 中沒有使用此 ID 的已發佈網頁專案。請檢查 ID，並在 fonts.adobe.com 上發佈該專案。',
  'fontProviders.adobe.project': '網頁專案 ID',
  'fontProviders.adobe.projectHelp':
    '在 fonts.adobe.com 上開啟「我的 Adobe Fonts」，然後開啟「網頁專案」。ID 是專案旁顯示的簡短代碼。它不是密碼：每個使用該專案的頁面都會顯示它。Stacki 從不要求你的 Adobe 密碼。',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki 無法讀取此提供者，因此保持原樣。請在程式碼中變更。',
  'fontProviders.draft.package': '選擇字型來自的套件。',
  'fontProviders.draft.project': '輸入你的 Adobe Fonts 網頁專案的 ID。',
  'fontProviders.freeCommercial': '可免費商用',
  'fontProviders.fromProvider': '來自 {provider}',
  'fontProviders.package.add': '新增套件…',
  'fontProviders.package.choose': '選擇套件',
  'fontProviders.package.chooseFamily': '選擇字型',
  'fontProviders.package.family': '字型',
  'fontProviders.package.familyHelp': '套件樣式表中宣告的字型。',
  'fontProviders.package.none': '此專案中還沒有字型套件。',
  'fontProviders.package.notInstalled': '已在 package.json 中，尚未安裝',
  'fontProviders.package.package': '套件',
  'fontProviders.package.packageHelp': '你的專案在 package.json 中列出的字型套件。建置網站時，Astro 會從套件中讀取字型檔案。',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': '可能不受支援',
  'fontProviders.support.missing': '此字型不包含 {name}，因此不會生效。',
  'fontProviders.support.remove': '移除 {name}',
  'fontProviders.support.unknown': '無法檢查此字型支援的內容。',
} as const satisfies CatalogOf<MessageKey>;
