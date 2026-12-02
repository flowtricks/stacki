// Simplified Chinese `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': '文章 ID',
  'cmsFeed.idFrom.link': '文章链接',
  'cmsFeed.idFrom.title': '文章标题',
  'cmsFeed.menu.open': '在浏览器中打开订阅源',
  'cmsFeed.menu.replace': '替换链接…',
  'cmsFeed.notFeedSource': '{collection} 不是订阅源。',
  'cmsFeed.pageWithoutFeed': '该页面没有指明订阅源。请改为粘贴订阅源本身的地址。',
  'cmsFeed.problem.badCharacter': '此订阅源含有订阅源中不允许的字符（第 {line} 行，第 {column} 列）。',
  'cmsFeed.problem.declarations': '此订阅源声明了自己的实体，出于安全考虑 Stacki 不会读取。',
  'cmsFeed.problem.malformed': '此订阅源的标记有错误（第 {line} 行，第 {column} 列）。',
  'cmsFeed.problem.notFeed': '该链接打开的是一个文件，但不是 RSS 或 Atom 订阅源。',
  'cmsFeed.problem.notUtf8': '此订阅源不是有效的 UTF-8 文本。',
  'cmsFeed.problem.otherEncoding': '此订阅源没有保存为 UTF-8 文本。请让其所有者以 UTF-8 发布。',
  'cmsFeed.problem.tooBig': '此订阅源的结构过大，无法安全读取（第 {line} 行，第 {column} 列）。',
  'cmsFeed.problem.tooLarge': '此订阅源超过 5 MB。',
  'cmsFeed.problem.tooManyItems': '此订阅源的文章超过 1,000 篇。',
  'cmsFeed.refresh.done': {
    other: '订阅源已更新：{count} 篇文章。',
  },
  'cmsFeed.remove.tip': '文章的已保存副本也会一并删除。撤销可以全部恢复。',
  'cmsFeed.replace.action': '替换',
  'cmsFeed.replace.title': '替换订阅源链接',
  'cmsFeed.step.address': '订阅源或网站地址',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': '订阅源',
  'cmsFeed.step.chooseTip': '此网站提供 {count} 个订阅源。请选择一个。',
  'cmsFeed.step.find': '查找订阅源',
  'cmsFeed.step.idFrom': '页面地址来自',
  'cmsFeed.step.itemsMax': '保留的文章数',
  'cmsFeed.step.itemsMaxTip': '最新的文章，最多 200 篇。',
  'cmsFeed.step.plainTextTip': '文章以纯文本保存：不含格式。',
  'cmsFeed.step.postCount': {
    other: '{count} 篇文章',
  },
  'cmsFeed.step.preview': '{title} 的最新文章',
  'cmsFeed.step.snapshot': '在站点中保存副本',
  'cmsFeed.step.snapshotTip': '如果网站构建时无法访问订阅源，将使用这份已保存的副本。',
  'cmsFeed.step.suggested': '推荐',
  'cmsFeed.undo.replace': '替换订阅源链接',
} as const satisfies CatalogOf<MessageKey>;
