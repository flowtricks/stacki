// Traditional Chinese (Taiwan) `settingsSource` strings (the code view shared by Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': '{file} 的程式碼',
  'settingsSource.readOnly': '唯讀',
  'settingsSource.readOnlyHelp': 'Stacki 目前無法安全地儲存此檔案，因此僅供閱讀。',
  'settingsSource.revert': '捨棄變更',
  'settingsSource.review.added': '新增的行',
  'settingsSource.review.creates': '建立 {file}',
  'settingsSource.review.edits': '{file}，從第 {line} 行起',
  'settingsSource.review.more': { other: '另有 {count} 行' },
  'settingsSource.review.removed': '移除的行',
  'settingsSource.review.same': '不需要變更：檔案已經是這樣。',
  'settingsSource.save': '儲存',
} as const satisfies CatalogOf<MessageKey>;
