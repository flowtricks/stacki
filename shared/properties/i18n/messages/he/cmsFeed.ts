// Hebrew `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'מזהה הפוסט',
  'cmsFeed.idFrom.link': 'קישור הפוסט',
  'cmsFeed.idFrom.title': 'כותרת הפוסט',
  'cmsFeed.menu.open': 'פתיחת הפיד בדפדפן',
  'cmsFeed.menu.replace': 'החלפת הקישור…',
  'cmsFeed.notFeedSource': '{collection} אינו מקור של פיד.',
  'cmsFeed.pageWithoutFeed': 'העמוד הזה לא מציין פיד. הדביקו במקום זאת את הכתובת של הפיד עצמו.',
  'cmsFeed.problem.badCharacter': 'בפיד הזה יש תו שאסור להשתמש בו בפיד (שורה {line}, עמודה {column}).',
  'cmsFeed.problem.declarations': 'הפיד הזה מגדיר ישויות משלו, ו-Stacki לא קורא אותן מטעמי בטיחות.',
  'cmsFeed.problem.malformed': 'יש טעות בסימון של הפיד הזה (שורה {line}, עמודה {column}).',
  'cmsFeed.problem.notFeed': 'הקישור הזה פותח קובץ, אבל לא פיד RSS או Atom.',
  'cmsFeed.problem.notUtf8': 'הפיד הזה אינו טקסט UTF-8 תקין.',
  'cmsFeed.problem.otherEncoding': 'הפיד הזה לא שמור כטקסט UTF-8. בקשו מהבעלים שלו לפרסם אותו ב-UTF-8.',
  'cmsFeed.problem.tooBig': 'המבנה של הפיד הזה גדול מדי לקריאה בטוחה (שורה {line}, עמודה {column}).',
  'cmsFeed.problem.tooLarge': 'הפיד הזה גדול מ-5 MB.',
  'cmsFeed.problem.tooManyItems': 'בפיד הזה יש יותר מ-1,000 פוסטים.',
  'cmsFeed.refresh.done': {
    one: 'הפיד עודכן: פוסט אחד.',
    two: 'הפיד עודכן: שני פוסטים.',
    other: 'הפיד עודכן: {count} פוסטים.',
  },
  'cmsFeed.remove.tip': 'גם העותק השמור של הפוסטים יימחק. ביטול מחזיר הכול.',
  'cmsFeed.replace.action': 'החלפה',
  'cmsFeed.replace.title': 'החלפת קישור הפיד',
  'cmsFeed.step.address': 'כתובת הפיד או האתר',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'פיד',
  'cmsFeed.step.chooseTip': 'באתר הזה יש {count} פידים. בחרו אחד.',
  'cmsFeed.step.find': 'מציאת פיד',
  'cmsFeed.step.idFrom': 'כתובות עמודים מתוך',
  'cmsFeed.step.itemsMax': 'מספר פוסטים לשמירה',
  'cmsFeed.step.itemsMaxTip': 'הפוסטים החדשים ביותר, עד 200.',
  'cmsFeed.step.plainTextTip': 'הפוסטים נשמרים כטקסט פשוט: העיצוב שלהם מושמט.',
  'cmsFeed.step.postCount': {
    one: 'פוסט אחד',
    two: 'שני פוסטים',
    other: '{count} פוסטים',
  },
  'cmsFeed.step.preview': 'הפוסטים הראשונים של {title}',
  'cmsFeed.step.snapshot': 'שמירת עותק באתר',
  'cmsFeed.step.snapshotTip': 'אם אי אפשר להגיע לפיד בזמן בניית האתר, ייעשה שימוש בעותק השמור הזה.',
  'cmsFeed.step.suggested': 'מוצע',
  'cmsFeed.undo.replace': 'החלפת קישור הפיד',
} as const satisfies CatalogOf<MessageKey>;
