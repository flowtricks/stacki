// Traditional Chinese `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': '最大的表單或動作請求',
  'configServer.actionBodySizeHelp': '表單或動作可傳送給依請求產生的頁面的最大資料量，單位為位元組。預設為 1 MB。',
  'configServer.allowedDomains': '允許的轉發主機',
  'configServer.allowedDomainsHelp': '網站前面的代理轉發請求時可以指明的主機。以程式碼撰寫。',
  'configServer.allowedHosts': '允許的預覽位址',
  'configServer.allowedHostsHelp': '預覽可透過哪些其他名稱開啟，例如 mysite.test。當通道或代理轉發到預覽時需要設定。',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': '新增一項政策，告訴瀏覽器哪些指令碼和樣式可以執行。詳細政策以程式碼撰寫。',
  'configServer.envSchemaHelp': '你的網站所需的環境變數，依名稱列出。它們的類型和值保留在程式碼和 .env 檔案中。',
  'configServer.headers': '預覽標頭',
  'configServer.headersHelp': '預覽隨每個頁面傳送的額外 HTTP 標頭。以程式碼撰寫。',
  'configServer.islandBodySize': '最大的伺服器島嶼請求',
  'configServer.islandBodySizeHelp': '伺服器島嶼可回傳的最大資料量，單位為位元組。預設為 1 MB。',
  'configServer.open': '開啟瀏覽器分頁',
  'configServer.openHelp': 'Astro 自帶的伺服器啟動時開啟你的瀏覽器。Stacki 的預覽不需要這個。',
  'configServer.toolbarPlacement': '工具列位置',
  'configServer.toolbarPlacement.center': '底部置中',
  'configServer.toolbarPlacement.left': '左下角',
  'configServer.toolbarPlacement.right': '右下角',
  'configServer.toolbarPlacementHelp': 'Astro 的工具列在預覽中的位置。',
  'configServer.validateSecrets': '啟動時檢查密鑰',
  'configServer.validateSecretsHelp': '網站啟動時就檢查機密變數是否存在，而不是等到頁面用到時才檢查。',
} as const satisfies CatalogOf<MessageKey>;
