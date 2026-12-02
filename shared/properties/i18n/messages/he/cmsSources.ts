// Hebrew `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': 'לא ניתן היה לקרוא את {collection}: {detail}',
  'cmsSources.backend.readOnly': '{collection} לקריאה בלבד כאן.',
  'cmsSources.kind.codeLoader': 'נבנה בקוד',
  'cmsSources.kind.connectedCms': 'CMS מחובר',
  'cmsSources.kind.contentCollection': 'אוסף',
  'cmsSources.kind.csvFile': 'קובץ גיליון (CSV)',
  'cmsSources.kind.dataFile': 'קובץ נתונים',
  'cmsSources.kind.restApi': 'API (קישור JSON)',
  'cmsSources.kind.rssFeed': 'פיד של בלוג או חדשות (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet או קישור CSV',
  'cmsSources.readOnly.builtByCode': 'קוד באתר הזה בונה את השורות האלה, ולכן אי אפשר לשנות אותן כאן.',
  'cmsSources.readOnly.differsFromBuild': 'האתר שלך קורא את הקובץ הזה אחרת מ-Stacki, ולכן העריכה כבויה כדי לשמור על כל שורה.',
  'cmsSources.readOnly.label': 'לקריאה בלבד',
  'cmsSources.readOnly.parserFailed': 'לא ניתן היה לקרוא את הקובץ הזה: {detail}',
  'cmsSources.readOnly.refused': 'האוסף הזה לקריאה בלבד.',
  'cmsSources.readOnly.webSource': 'השורות האלה מגיעות מהרשת. משנים אותן במקום שבו הן נמצאות.',
  'cmsSources.refresh.action': 'רענון',
  'cmsSources.refresh.done': 'מעודכן.',
  'cmsSources.refresh.failed': 'לא ניתן היה לעדכן. מוצגות השורות האחרונות.',
  'cmsSources.refresh.local': 'השורות האלה נמצאות בקבצים של האתר שלך.',
  'cmsSources.refresh.never': 'עדיין לא נטען',
  'cmsSources.refresh.nothing': 'אין מה לרענן. השורות האלה נמצאות בקבצים של האתר שלך.',
  'cmsSources.refresh.running': 'מרענן…',
  'cmsSources.refresh.stale': 'לא ניתן היה לעדכן. מוצגים נתונים מ-{time}.',
  'cmsSources.refresh.updated': 'עודכן {time}',
  'cmsSources.skipped': {
    one: 'שורה {count} ללא id או slug, או שחוזרת על אחד מהם, ולכן האתר שלך מדלג עליה.',
    two: '{count} שורות ללא id או slug, או שחוזרות על אחד מהם, ולכן האתר שלך מדלג עליהן.',
    other: '{count} שורות ללא id או slug, או שחוזרות על אחד מהם, ולכן האתר שלך מדלג עליהן.',
  },
  'cmsSources.support.astroMissing': 'קודם מתקינים את החבילות של האתר הזה.',
  'cmsSources.support.needsAstro5': 'נדרש Astro 5 ומעלה.',
} as const satisfies CatalogOf<MessageKey>;
