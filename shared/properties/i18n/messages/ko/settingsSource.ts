// Korean `settingsSource` strings (review changes and the code view in Settings > Site and Settings > Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': '{file} 코드',
  'settingsSource.readOnly': '읽기 전용',
  'settingsSource.readOnlyHelp': '지금은 Stacki가 이 파일을 안전하게 저장할 수 없어 읽기용으로만 표시됩니다.',
  'settingsSource.revert': '변경 사항 버리기',
  'settingsSource.review.added': '추가된 줄',
  'settingsSource.review.creates': '{file} 만들기',
  'settingsSource.review.edits': '{file}, {line}번째 줄부터',
  'settingsSource.review.more': { other: '{count}줄 더' },
  'settingsSource.review.removed': '삭제된 줄',
  'settingsSource.review.same': '바꿀 내용이 없습니다. 파일에 이미 이렇게 적혀 있습니다.',
  'settingsSource.save': '저장',
} as const satisfies CatalogOf<MessageKey>;
