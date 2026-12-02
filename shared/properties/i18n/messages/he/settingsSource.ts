// Hebrew `settingsSource` strings (review changes and the code view in Settings > Site and Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': 'הקוד של {file}',
  'settingsSource.readOnly': 'לקריאה בלבד',
  'settingsSource.readOnlyHelp': 'כרגע Stacki לא יכול לשמור את הקובץ הזה בבטחה, ולכן הוא מוצג לקריאה.',
  'settingsSource.revert': 'ביטול השינויים',
  'settingsSource.review.added': 'שורות שנוספו',
  'settingsSource.review.creates': 'יוצר את {file}',
  'settingsSource.review.edits': '{file}, מהשורה {line}',
  'settingsSource.review.more': { one: 'שורה {count} נוספת', two: '{count} שורות נוספות', other: '{count} שורות נוספות' },
  'settingsSource.review.removed': 'שורות שהוסרו',
  'settingsSource.review.same': 'אין מה לשנות: הקובץ כבר אומר את זה.',
  'settingsSource.save': 'שמירה',
} as const satisfies CatalogOf<MessageKey>;
