// Hebrew `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'הקנבס',
  'recovery.pane.codeView': 'תצוגת הקוד',
  'recovery.pane.leftPanel': 'הלוח הזה',
  'recovery.pane.rightPanel': 'הלוח הזה',
  'recovery.reason.loadFailed': 'חלון האפליקציה לא הצליח להיטען ({description}, קוד {code}).',
  'recovery.reason.loopGuard': 'החלון נטען מחדש {count} פעמים והמשיך להיכשל, ולכן Stacki הפסיק לנסות.',
  'recovery.reason.renderError': 'הממשק קרס בזמן הציור: {message}',
  'recovery.reason.rendererGone': 'חלון האפליקציה נעצר באופן בלתי צפוי ({reason}).',
  'recovery.screen.copied': 'הועתק',
  'recovery.screen.copyDetails': 'העתקת פרטים',
  'recovery.screen.filesSafe': 'קובצי הפרויקט שלך בדיסק לא השתנו.',
  'recovery.screen.openProject': 'פתיחת פרויקט אחר',
  'recovery.screen.reload': 'טעינה מחדש',
  'recovery.screen.title': 'Stacki צריך להתאושש',
} as const satisfies CatalogOf<MessageKey>;
