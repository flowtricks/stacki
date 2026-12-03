// Hebrew `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'הוספת תמיכה ב-Astro ל-Prettier',
  'formatting.astro.added': 'Prettier מעצב עכשיו קובצי .astro.',
  'formatting.astro.adding': 'מוסיף תמיכה ב-Astro ל-Prettier…',
  'formatting.astro.copy': 'העתקת השורות',
  'formatting.astro.failed': 'Stacki לא הצליח להוסיף תמיכה ב-Astro ל-Prettier.',
  'formatting.astro.failedDetail': 'Stacki לא הצליח להוסיף תמיכה ב-Astro ל-Prettier: {detail}',
  'formatting.astro.manualBody': 'הגדרת ה-Prettier הזו כתובה כקוד, ולכן Stacki משאיר אותה לכם. הוסיפו אליה את השורות האלה ועצבו שוב.',
  'formatting.astro.manualTitle': 'הוסיפו את השורות האלה אל {file}',
  'formatting.choice.none': 'ללא מעצב',
  'formatting.choice.notInstalled': 'לא מותקן בפרויקט הזה',
  'formatting.choice.project': 'מהפרויקט הזה',
  'formatting.choice.projectDetected': 'מהפרויקט הזה ({formatter})',
  'formatting.choice.projectNothing': 'מהפרויקט הזה (לא נמצא)',
  'formatting.create.label': 'מעצב',
  'formatting.formatterFallback': 'המעצב',
  'formatting.reason.astroSupport': 'Prettier צריך את תוסף ה-Astro שלו כדי לעצב קובצי .astro.',
  'formatting.reason.notInstalled': '{formatter} לא מותקן בפרויקט הזה. התקינו אותו ונסו שוב.',
  'formatting.reason.other': 'הפרויקט הזה מתעצב באמצעות {formatter}, ש-Stacki עדיין לא יכול להריץ.',
  'formatting.reason.setting': 'העיצוב כבוי בפרויקט הזה בהגדרות > הגדרות העורך.',
  'formatting.settings.formatter.info': 'מעצב קוד עם המעצב המותקן בפרויקט הזה, לפי ההגדרות שלו. קיצור דרך: {shortcut}.',
  'formatting.settings.formatter.label': 'מעצב',
  'formatting.settings.saveFailed': 'Stacki לא הצליח לשמור את הגדרת המעצב.',
  'formatting.settings.unreadable': 'לא ניתן היה לקרוא את הגדרת המעצב של הפרויקט, ולכן משתמשים בברירות המחדל. שינוי כאן יחליף אותה.',
} as const satisfies CatalogOf<MessageKey>;
