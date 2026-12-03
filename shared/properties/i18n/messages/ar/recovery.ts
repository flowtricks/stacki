// Arabic `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'اللوحة',
  'recovery.pane.codeView': 'عرض الكود',
  'recovery.pane.leftPanel': 'هذه اللوحة',
  'recovery.pane.rightPanel': 'هذه اللوحة',
  'recovery.reason.loadFailed': 'تعذّر تحميل نافذة التطبيق ({description}، الرمز {code}).',
  'recovery.reason.loopGuard': 'أُعيد تحميلها {count} مرات واستمرت في الفشل، فتوقف Stacki عن المحاولة.',
  'recovery.reason.renderError': 'تعطّلت الواجهة أثناء الرسم: {message}',
  'recovery.reason.rendererGone': 'توقفت نافذة التطبيق بشكل غير متوقع ({reason}).',
  'recovery.screen.copied': 'تم النسخ',
  'recovery.screen.copyDetails': 'نسخ التفاصيل',
  'recovery.screen.filesSafe': 'لم تتغير ملفات مشروعك على القرص.',
  'recovery.screen.openProject': 'فتح مشروع آخر',
  'recovery.screen.reload': 'إعادة التحميل',
  'recovery.screen.title': 'يحتاج Stacki إلى التعافي',
} as const satisfies CatalogOf<MessageKey>;
