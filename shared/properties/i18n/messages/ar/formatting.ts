// Arabic `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'إضافة دعم Astro إلى Prettier',
  'formatting.astro.added': 'أصبح Prettier ينسّق ملفات .astro.',
  'formatting.astro.adding': 'جارٍ إضافة دعم Astro إلى Prettier…',
  'formatting.astro.copy': 'نسخ الأسطر',
  'formatting.astro.failed': 'تعذّر على Stacki إضافة دعم Astro إلى Prettier.',
  'formatting.astro.failedDetail': 'تعذّر على Stacki إضافة دعم Astro إلى Prettier: {detail}',
  'formatting.astro.manualBody': 'إعداد Prettier هذا مكتوب ككود، لذا يتركه Stacki لك. أضف هذه الأسطر إليه، ثم نسّق مرة أخرى.',
  'formatting.astro.manualTitle': 'أضف هذه الأسطر إلى {file}',
  'formatting.choice.none': 'بدون منسّق',
  'formatting.choice.notInstalled': 'غير مثبّت في هذا المشروع',
  'formatting.choice.project': 'من هذا المشروع',
  'formatting.choice.projectDetected': 'من هذا المشروع ({formatter})',
  'formatting.choice.projectNothing': 'من هذا المشروع (لم يُعثر على أي منسّق)',
  'formatting.create.label': 'المنسّق',
  'formatting.formatterFallback': 'المنسّق',
  'formatting.reason.astroSupport': 'يحتاج Prettier إلى إضافة Astro الخاصة به لتنسيق ملفات .astro.',
  'formatting.reason.notInstalled': '{formatter} غير مثبّت في هذا المشروع. ثبّته ثم حاول مرة أخرى.',
  'formatting.reason.other': 'ينسّق هذا المشروع باستخدام {formatter}، وStacki لا يستطيع تشغيله بعد.',
  'formatting.reason.setting': 'التنسيق متوقف لهذا المشروع في الإعدادات > إعدادات المحرر.',
  'formatting.settings.formatter.info': 'ينسّق الكود باستخدام المنسّق المثبّت في هذا المشروع وبإعداداته الخاصة. الاختصار: {shortcut}.',
  'formatting.settings.formatter.label': 'المنسّق',
  'formatting.settings.saveFailed': 'تعذّر على Stacki حفظ إعداد المنسّق.',
  'formatting.settings.unreadable': 'تعذّرت قراءة إعداد منسّق المشروع، لذا تُستخدم القيم الافتراضية. أي تغيير هنا سيستبدله.',
} as const satisfies CatalogOf<MessageKey>;
