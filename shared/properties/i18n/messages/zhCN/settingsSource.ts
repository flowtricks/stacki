// Simplified Chinese `settingsSource` strings (the code view shared by Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': '{file} 的代码',
  'settingsSource.readOnly': '只读',
  'settingsSource.readOnlyHelp': 'Stacki 目前无法安全地保存此文件，因此仅供阅读。',
  'settingsSource.revert': '放弃更改',
  'settingsSource.review.added': '新增的行',
  'settingsSource.review.creates': '创建 {file}',
  'settingsSource.review.edits': '{file}，从第 {line} 行起',
  'settingsSource.review.more': { other: '另有 {count} 行' },
  'settingsSource.review.removed': '删除的行',
  'settingsSource.review.same': '无需更改：文件已经是这样。',
  'settingsSource.save': '保存',
} as const satisfies CatalogOf<MessageKey>;
