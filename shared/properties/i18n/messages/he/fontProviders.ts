// Hebrew `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'הצגת הגופנים שלו',
  'fontProviders.adobe.notFound': 'ל-Adobe Fonts אין פרויקט רשת שפורסם עם המזהה הזה. בדקו את המזהה ופרסמו את הפרויקט ב-fonts.adobe.com.',
  'fontProviders.adobe.project': 'מזהה פרויקט רשת',
  'fontProviders.adobe.projectHelp':
    'ב-fonts.adobe.com פתחו את My Adobe Fonts ואז את Web Projects. המזהה הוא הקוד הקצר שמופיע ליד הפרויקט. הוא לא סיסמה: כל דף שמשתמש בפרויקט מציג אותו. Stacki אף פעם לא מבקש את סיסמת Adobe שלכם.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'Stacki לא יכול לקרוא את הספק הזה, ולכן משאיר אותו כפי שנכתב. שנו אותו בקוד.',
  'fontProviders.draft.package': 'בחרו את החבילה שממנה מגיע הגופן.',
  'fontProviders.draft.project': 'הקלידו את המזהה של פרויקט הרשת שלכם ב-Adobe Fonts.',
  'fontProviders.freeCommercial': 'חינם לשימוש מסחרי',
  'fontProviders.fromProvider': 'מ-{provider}',
  'fontProviders.package.add': 'הוספת חבילה…',
  'fontProviders.package.choose': 'בחירת חבילה',
  'fontProviders.package.chooseFamily': 'בחירת גופן',
  'fontProviders.package.family': 'גופן',
  'fontProviders.package.familyHelp': 'הגופנים שגיליון הסגנונות של החבילה מגדיר.',
  'fontProviders.package.none': 'עדיין אין חבילות גופנים בפרויקט הזה.',
  'fontProviders.package.notInstalled': 'ב-package.json, עדיין לא מותקנת',
  'fontProviders.package.package': 'חבילה',
  'fontProviders.package.packageHelp': 'חבילות גופנים שהפרויקט שלכם מפרט ב-package.json. כשהאתר נבנה, Astro קורא את קובצי הגופן מהחבילה.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'ייתכן שאין תמיכה',
  'fontProviders.support.missing': '{name} לא קיים בגופן הזה, ולכן אין לו השפעה.',
  'fontProviders.support.remove': 'הסרת {name}',
  'fontProviders.support.unknown': 'לא ניתן היה לבדוק במה הגופן הזה תומך.',
} as const satisfies CatalogOf<MessageKey>;
