// Hebrew `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'בקשת הטופס או הפעולה הגדולה ביותר',
  'configServer.actionBodySizeHelp': 'הכמות הגדולה ביותר של נתונים, בבייטים, שטופס או פעולה רשאים לשלוח לדף שנוצר לפי בקשה. ברירת המחדל היא 1 MB.',
  'configServer.allowedDomains': 'מארחי העברה מותרים',
  'configServer.allowedDomainsHelp': 'מארחים שפרוקסי שלפני האתר שלכם רשאי לציין כשהוא מעביר בקשות. נכתבים כקוד.',
  'configServer.allowedHosts': 'כתובות תצוגה מקדימה מותרות',
  'configServer.allowedHostsHelp': 'שמות נוספים שאפשר לפתוח בהם את התצוגה המקדימה, כמו mysite.test. נדרש כשמנהרה או פרוקסי מעבירים אליה.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'מוסיף מדיניות שאומרת לדפדפנים אילו סקריפטים וסגנונות מותר להריץ. מדיניות מפורטת נכתבת כקוד.',
  'configServer.envSchemaHelp': 'משתני הסביבה שהאתר שלכם מצפה להם, לפי שם. הסוגים והערכים שלהם נשארים בקוד ובקובצי .env.',
  'configServer.headers': 'כותרות תצוגה מקדימה',
  'configServer.headersHelp': 'כותרות HTTP נוספות שהתצוגה המקדימה שולחת עם כל דף. נכתבות כקוד.',
  'configServer.islandBodySize': 'בקשת האי השרת הגדולה ביותר',
  'configServer.islandBodySizeHelp': 'הכמות הגדולה ביותר של נתונים, בבייטים, שאי שרת רשאי להחזיר. ברירת המחדל היא 1 MB.',
  'configServer.open': 'פתיחת לשונית דפדפן',
  'configServer.openHelp': 'פותח את הדפדפן כשהשרת של Astro עצמו מתחיל. התצוגה המקדימה של Stacki לא צריכה זאת.',
  'configServer.toolbarPlacement': 'מיקום סרגל הכלים',
  'configServer.toolbarPlacement.center': 'למטה במרכז',
  'configServer.toolbarPlacement.left': 'למטה משמאל',
  'configServer.toolbarPlacement.right': 'למטה מימין',
  'configServer.toolbarPlacementHelp': 'איפה סרגל הכלים של Astro נמצא בתצוגה המקדימה.',
  'configServer.validateSecrets': 'בדיקת סודות בהפעלה',
  'configServer.validateSecretsHelp': 'בודק שמשתנים סודיים קיימים כשהאתר מתחיל, ולא רק כשדף משתמש בהם.',
} as const satisfies CatalogOf<MessageKey>;
