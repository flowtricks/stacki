// Traditional Chinese (Taiwan) `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': '文章 ID',
  'cmsFeed.idFrom.link': '文章連結',
  'cmsFeed.idFrom.title': '文章標題',
  'cmsFeed.menu.open': '在瀏覽器中開啟訂閱源',
  'cmsFeed.menu.replace': '取代連結…',
  'cmsFeed.notFeedSource': '{collection} 不是訂閱源。',
  'cmsFeed.pageWithoutFeed': '該頁面沒有指明訂閱源。請改為貼上訂閱源本身的網址。',
  'cmsFeed.problem.badCharacter': '此訂閱源含有訂閱源中不允許的字元（第 {line} 行，第 {column} 欄）。',
  'cmsFeed.problem.declarations': '此訂閱源宣告了自己的實體，基於安全考量 Stacki 不會讀取。',
  'cmsFeed.problem.malformed': '此訂閱源的標記有錯誤（第 {line} 行，第 {column} 欄）。',
  'cmsFeed.problem.notFeed': '該連結開啟的是一個檔案，但不是 RSS 或 Atom 訂閱源。',
  'cmsFeed.problem.notUtf8': '此訂閱源不是有效的 UTF-8 文字。',
  'cmsFeed.problem.otherEncoding': '此訂閱源並未儲存為 UTF-8 文字。請其擁有者改以 UTF-8 發布。',
  'cmsFeed.problem.tooBig': '此訂閱源的結構過大，無法安全讀取（第 {line} 行，第 {column} 欄）。',
  'cmsFeed.problem.tooLarge': '此訂閱源超過 5 MB。',
  'cmsFeed.problem.tooManyItems': '此訂閱源的文章超過 1,000 篇。',
  'cmsFeed.refresh.done': {
    other: '訂閱源已更新：{count} 篇文章。',
  },
  'cmsFeed.remove.tip': '文章的已儲存副本也會一併刪除。復原可以全部找回。',
  'cmsFeed.replace.action': '取代',
  'cmsFeed.replace.title': '取代訂閱源連結',
  'cmsFeed.step.address': '訂閱源或網站網址',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': '訂閱源',
  'cmsFeed.step.chooseTip': '此網站提供 {count} 個訂閱源。請選擇一個。',
  'cmsFeed.step.find': '尋找訂閱源',
  'cmsFeed.step.idFrom': '頁面網址來自',
  'cmsFeed.step.itemsMax': '保留的文章數',
  'cmsFeed.step.itemsMaxTip': '最新的文章，最多 200 篇。',
  'cmsFeed.step.plainTextTip': '文章以純文字儲存：不含格式。',
  'cmsFeed.step.postCount': {
    other: '{count} 篇文章',
  },
  'cmsFeed.step.preview': '{title} 的最新文章',
  'cmsFeed.step.snapshot': '在網站中儲存副本',
  'cmsFeed.step.snapshotTip': '如果網站建置時無法連線到訂閱源，將使用這份已儲存的副本。',
  'cmsFeed.step.suggested': '建議',
  'cmsFeed.undo.replace': '取代訂閱源連結',
} as const satisfies CatalogOf<MessageKey>;
