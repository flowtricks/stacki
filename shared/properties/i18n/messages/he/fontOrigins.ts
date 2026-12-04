// Hebrew `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'הצגת הגופנים שלו',
  'fontOrigins.adobe.notFound': 'ל-Adobe Fonts אין פרויקט רשת שפורסם עם המזהה הזה. בדקו את המזהה ופרסמו את הפרויקט ב-fonts.adobe.com.',
  'fontOrigins.adobe.project': 'מזהה פרויקט רשת',
  'fontOrigins.adobe.projectHelp':
    'ב-fonts.adobe.com פתחו את My Adobe Fonts ואז את Web Projects. המזהה הוא הקוד הקצר שמופיע ליד הפרויקט. הוא לא סיסמה: כל דף שמשתמש בפרויקט מציג אותו. Stacki אף פעם לא מבקש את סיסמת Adobe שלכם.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki לא יכול לקרוא את הספק הזה, ולכן משאיר אותו כפי שנכתב. שנו אותו בקוד.',
  'fontOrigins.draft.package': 'בחרו את החבילה שממנה מגיע הגופן.',
  'fontOrigins.draft.project': 'הקלידו את המזהה של פרויקט הרשת שלכם ב-Adobe Fonts.',
  'fontOrigins.freeCommercial': 'חינם לשימוש מסחרי',
  'fontOrigins.fromProvider': 'מ-{provider}',
  'fontOrigins.package.add': 'הוספת חבילה…',
  'fontOrigins.package.choose': 'בחירת חבילה',
  'fontOrigins.package.chooseFamily': 'בחירת גופן',
  'fontOrigins.package.family': 'גופן',
  'fontOrigins.package.familyHelp': 'הגופנים שגיליון הסגנונות של החבילה מגדיר.',
  'fontOrigins.package.none': 'עדיין אין חבילות גופנים בפרויקט הזה.',
  'fontOrigins.package.notInstalled': 'ב-package.json, עדיין לא מותקנת',
  'fontOrigins.package.package': 'חבילה',
  'fontOrigins.package.packageHelp': 'חבילות גופנים שהפרויקט שלכם מפרט ב-package.json. כשהאתר נבנה, Astro קורא את קובצי הגופן מהחבילה.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'ייתכן שאין תמיכה',
  'fontOrigins.support.missing': '{name} לא קיים בגופן הזה, ולכן אין לו השפעה.',
  'fontOrigins.support.remove': 'הסרת {name}',
  'fontOrigins.support.unknown': 'לא ניתן היה לבדוק במה הגופן הזה תומך.',
} as const satisfies CatalogOf<MessageKey>;
