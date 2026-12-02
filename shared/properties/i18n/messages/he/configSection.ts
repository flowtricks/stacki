// Hebrew `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'סגירה',
  'configSection.cluster.bodyLimits': 'מגבלות גודל בקשות',
  'configSection.cluster.browserTargets': 'דפדפני יעד',
  'configSection.cluster.buildOutput': 'פלט בנייה',
  'configSection.cluster.building': 'בנייה',
  'configSection.cluster.codeBlocks': 'בלוקי קוד',
  'configSection.cluster.dependencies': 'תלויות',
  'configSection.cluster.devServer': 'שרת פיתוח',
  'configSection.cluster.elsewhere': 'מוגדר במסכים אחרים',
  'configSection.cluster.folders': 'תיקיות',
  'configSection.cluster.layoutFit': 'פריסה והתאמה',
  'configSection.cluster.plugins': 'תוספים',
  'configSection.cluster.remoteImages': 'תמונות מרוחקות',
  'configSection.done': 'סיום',
  'configSection.inSection': 'ב-{section}',
  'configSection.more': 'אפשרויות נוספות',
  'configSection.pending': {
    one: 'שינוי אחד לבדיקה',
    two: 'שני שינויים לבדיקה',
    other: '{count} שינויים לבדיקה',
  },
  'configSection.reset': 'איפוס הקטע',
  'configSection.resetHelp': 'מחזיר כל אפשרות שהוגדרה כאן לברירת המחדל של Astro. אפשר לבדוק את השינוי לפני שהוא נשמר.',
  'configSection.summary.code': '{label} מוגדר בקוד',
  'configSection.summary.default': 'ברירת מחדל',
  'configSection.summary.entries': {
    one: '{label}: ערך אחד',
    two: '{label}: שני ערכים',
    other: '{label}: {count} ערכים',
  },
  'configSection.summary.imageDomains': {
    one: 'תמונות מרוחקות מאתר אחד',
    two: 'תמונות מרוחקות משני אתרים',
    other: 'תמונות מרוחקות מ-{count} אתרים',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: 'שפה אחת',
    two: 'שתי שפות',
    other: '{count} שפות',
  },
  'configSection.summary.more': '+{count} נוספים',
  'configSection.summary.off': '{label} כבוי',
  'configSection.summary.on': '{label} פעיל',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'אלה יותר שינויים ממה ששמירה אחת מכילה. לחצו על סיום עבור חלק מהם קודם, ואז עבור השאר.',
} as const satisfies CatalogOf<MessageKey>;
