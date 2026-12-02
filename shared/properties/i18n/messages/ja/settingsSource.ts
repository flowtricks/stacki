// Japanese `settingsSource` strings (review changes and the code view in Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': '{file} のコード',
  'settingsSource.readOnly': '読み取り専用',
  'settingsSource.readOnlyHelp': '現在 Stacki はこのファイルを安全に保存できないため、閲覧のみで表示しています。',
  'settingsSource.revert': '変更を破棄',
  'settingsSource.review.added': '追加された行',
  'settingsSource.review.creates': '{file} を作成します',
  'settingsSource.review.edits': '{file}、{line} 行目から',
  'settingsSource.review.more': { other: '他 {count} 行' },
  'settingsSource.review.removed': '削除された行',
  'settingsSource.review.same': '変更の必要はありません。ファイルはすでにこの内容です。',
  'settingsSource.save': '保存',
} as const satisfies CatalogOf<MessageKey>;
