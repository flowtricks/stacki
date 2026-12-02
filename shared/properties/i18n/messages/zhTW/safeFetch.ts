// Traditional Chinese (Taiwan) `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': '這不是完整的網址。請檢查連結後重新貼上。',
  'safeFetch.badContentType.other': '該連結傳回的不是 Stacki 預期的資料類型。',
  'safeFetch.badContentType.webPage': '該連結開啟的是網頁，而不是資料檔案。',
  'safeFetch.badHeader': '此連結的金鑰包含無法傳送的字元。請在設定中檢查它的值。',
  'safeFetch.badRedirect': '該連結會把 Stacki 帶到它不會跟隨的地方。請改用最終網址。',
  'safeFetch.badResponse': '該網站傳回了 Stacki 無法讀取的回應。',
  'safeFetch.blockedAddress': '該連結指向這台電腦或私人網路，因此 Stacki 不會開啟它。',
  'safeFetch.blockedPort': 'Stacki 只開啟使用標準安全連接埠，或大於 1023 的連接埠的連結。',
  'safeFetch.blockedScheme': 'Stacki 只開啟以 https:// 開頭的安全連結。',
  'safeFetch.busy': 'Stacki 一次擷取的內容太多了。請稍後再試。',
  'safeFetch.connectFailure': '無法連線到該網站。請檢查連結，並確認這台電腦已連上網路。',
  'safeFetch.credentialsInAddress': '請從連結中移除使用者名稱和密碼。金鑰請改用標頭傳送。',
  'safeFetch.dnsFailure': 'Stacki 找不到該網站。請檢查連結是否有拼字錯誤。',
  'safeFetch.httpStatus': '該網站回應了錯誤（{status}）。',
  'safeFetch.rateLimited': 'Stacki 對該網站的請求太頻繁了。請稍後再試。',
  'safeFetch.timeout': '該網站在 {seconds} 秒內沒有回應。',
  'safeFetch.tlsFailure': '無法驗證該網站的安全憑證，因此 Stacki 沒有開啟它。',
  'safeFetch.tooLarge': '該回應超過 {size}，超出 Stacki 能讀取的範圍。',
  'safeFetch.tooManyRedirects': '該連結重新導向的次數太多。',
} as const satisfies CatalogOf<MessageKey>;
