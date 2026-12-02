// Arabic `settingsSource` strings (review changes and the code view in Settings > Site and Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'شيفرة {file}',
  'settingsSource.readOnly': 'للقراءة فقط',
  'settingsSource.readOnlyHelp': 'لا يستطيع Stacki حفظ هذا الملف بأمان الآن، لذلك يُعرض للقراءة.',
  'settingsSource.revert': 'تجاهل التغييرات',
  'settingsSource.review.added': 'أسطر مضافة',
  'settingsSource.review.creates': 'ينشئ {file}',
  'settingsSource.review.edits': '{file}، من السطر {line}',
  'settingsSource.review.more': {
    zero: 'لا أسطر أخرى',
    one: 'سطر واحد آخر',
    two: 'سطران آخران',
    few: '{count} أسطر أخرى',
    many: '{count} سطرًا آخر',
    other: '{count} سطر آخر',
  },
  'settingsSource.review.removed': 'أسطر محذوفة',
  'settingsSource.review.same': 'لا شيء يحتاج إلى تغيير: الملف يقول هذا بالفعل.',
  'settingsSource.save': 'حفظ',
} as const satisfies CatalogOf<MessageKey>;
