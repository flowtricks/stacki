// Hebrew `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'סביבת עבודה של Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp': 'מאפשר לכלי המפתחים של Chrome לשמור עריכות ישירות בקובצי הפרויקט שלכם בזמן התצוגה המקדימה.',
  'configExperimental.clientPrerender': 'רינדור מוקדם של דפים מקושרים',
  'configExperimental.clientPrerenderHelp': 'דפדפנים נתמכים טוענים במלואם דפים שנטענו מראש, כך שהם נפתחים מיד. עובד יחד עם טעינה מוקדמת.',
  'configExperimental.collectionStorage': 'קובצי מאגר התוכן',
  'configExperimental.collectionStorage.chunked': 'מפוצל לחלקים',
  'configExperimental.collectionStorage.single': 'קובץ אחד',
  'configExperimental.collectionStorageHelp': 'מפצל מאגר תוכן גדול מאוד לקבצים קטנים יותר, עבור מארחים שמגבילים את גודל הקובץ.',
  'configExperimental.contentIntellisense': 'רמזים בעורך התוכן',
  'configExperimental.contentIntellisenseHelp': 'עורכי קוד מציעים שדות בזמן שאתם כותבים קובצי תוכן כמו Markdown.',
  'configExperimental.incrementalBuild': 'בניות מצטברות',
  'configExperimental.incrementalBuildHelp': 'מדלג על דפים שהנתונים והקוד שלהם לא השתנו מאז הבנייה האחרונה.',
  'configExperimental.legacyCollections': 'אוספי תוכן ישנים',
  'configExperimental.legacyCollectionsHelp': 'שומר על אוספי תוכן שנכתבו עבור Astro 4 תקינים בזמן שאתם מעבירים אותם.',
  'configExperimental.parallelPrerender': 'בנייה על כמה ליבות',
  'configExperimental.parallelPrerenderHelp': 'בונה דפים על כמה ליבות מעבד בו-זמנית. מהיר יותר לאתרים גדולים, אך משתמש ביותר זיכרון.',
  'configExperimental.redirectPage': 'דף הפניה מותאם אישית',
  'configExperimental.redirectPageHelp': 'משתמש ב-src/pages/3xx.astro שלכם עבור הדפים שההפניות יוצרות.',
  'configExperimental.svgOptimizer': 'מיטוב SVG',
  'configExperimental.svgOptimizerHelp': 'מקטין קובצי SVG כשהאתר נבנה. נכתב כקוד.',
} as const satisfies CatalogOf<MessageKey>;
