// Simplified Chinese `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '无法读取 {collection}：{detail}',
  'cmsSources.backend.readOnly': '{collection} 在这里是只读的。',
  'cmsSources.kind.codeLoader': '由代码生成',
  'cmsSources.kind.connectedCms': '已连接的 CMS',
  'cmsSources.kind.contentCollection': '集合',
  'cmsSources.kind.csvFile': '表格文件（CSV）',
  'cmsSources.kind.dataFile': '数据文件',
  'cmsSources.kind.restApi': 'API（JSON 链接）',
  'cmsSources.kind.rssFeed': '博客或新闻订阅源（RSS）',
  'cmsSources.kind.sheetLink': 'Google Sheet 或 CSV 链接',
  'cmsSources.readOnly.builtByCode': '这些行由网站中的代码生成，因此无法在这里修改。',
  'cmsSources.readOnly.differsFromBuild': '你的网站读取此文件的方式与 Stacki 不同，因此已关闭编辑，以确保每一行都安全。',
  'cmsSources.readOnly.label': '只读',
  'cmsSources.readOnly.parserFailed': '无法读取此文件：{detail}',
  'cmsSources.readOnly.refused': '此集合是只读的。',
  'cmsSources.readOnly.webSource': '这些行来自网络，请在其原处修改。',
  'cmsSources.refresh.action': '刷新',
  'cmsSources.refresh.done': '已是最新。',
  'cmsSources.refresh.failed': '无法更新，正在显示上次的行。',
  'cmsSources.refresh.local': '这些行保存在你网站的文件中。',
  'cmsSources.refresh.never': '尚未获取',
  'cmsSources.refresh.nothing': '无需刷新。这些行保存在你网站的文件中。',
  'cmsSources.refresh.running': '正在刷新…',
  'cmsSources.refresh.stale': '无法更新，正在显示 {time} 的数据。',
  'cmsSources.refresh.updated': '{time}更新',
  'cmsSources.skipped': {
    other: '有 {count} 行没有 id 或 slug，或与其他行重复，因此你的网站会跳过它们。',
  },
  'cmsSources.support.astroMissing': '请先安装此网站的软件包。',
  'cmsSources.support.needsAstro5': '需要 Astro 5 或更高版本。',
} as const satisfies CatalogOf<MessageKey>;
