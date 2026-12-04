// Arabic `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'عرض خطوطه',
  'fontOrigins.adobe.notFound': 'لا يوجد في Adobe Fonts مشروع ويب منشور بهذا المعرّف. تحقق من المعرّف، وانشر المشروع على fonts.adobe.com.',
  'fontOrigins.adobe.project': 'معرّف مشروع الويب',
  'fontOrigins.adobe.projectHelp':
    'على fonts.adobe.com، افتح My Adobe Fonts ثم Web Projects. المعرّف هو الرمز القصير الظاهر بجانب مشروعك. وهو ليس كلمة مرور: كل صفحة تستخدم المشروع تعرضه. لا يطلب Stacki كلمة مرور Adobe أبدًا.',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'لا يستطيع Stacki قراءة هذا المزوّد، لذا يتركه كما هو مكتوب. غيّره في الشيفرة.',
  'fontOrigins.draft.package': 'اختر الحزمة التي يأتي منها الخط.',
  'fontOrigins.draft.project': 'اكتب معرّف مشروع الويب الخاص بك في Adobe Fonts.',
  'fontOrigins.freeCommercial': 'مجاني للاستخدام التجاري',
  'fontOrigins.fromProvider': 'من {provider}',
  'fontOrigins.package.add': 'إضافة حزمة…',
  'fontOrigins.package.choose': 'اختر حزمة',
  'fontOrigins.package.chooseFamily': 'اختر خطًا',
  'fontOrigins.package.family': 'الخط',
  'fontOrigins.package.familyHelp': 'الخطوط التي تعرّفها ورقة أنماط الحزمة.',
  'fontOrigins.package.none': 'لا توجد حزم خطوط في هذا المشروع بعد.',
  'fontOrigins.package.notInstalled': 'في package.json، لم تُثبّت بعد',
  'fontOrigins.package.package': 'الحزمة',
  'fontOrigins.package.packageHelp': 'حزم الخطوط التي يذكرها مشروعك في package.json. عند بناء الموقع، يقرأ Astro ملفات الخط من الحزمة.',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'قد لا يكون مدعومًا',
  'fontOrigins.support.missing': '{name} غير موجود في هذا الخط، لذا لا تأثير له.',
  'fontOrigins.support.remove': 'إزالة {name}',
  'fontOrigins.support.unknown': 'تعذّر التحقق مما يدعمه هذا الخط.',
} as const satisfies CatalogOf<MessageKey>;
