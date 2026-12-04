// Arabic `fontProviders` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontProviders';

export const messages = {
  'fontProviders.adobe.load': 'عرض خطوطه',
  'fontProviders.adobe.notFound': 'لا يوجد في Adobe Fonts مشروع ويب منشور بهذا المعرّف. تحقق من المعرّف، وانشر المشروع على fonts.adobe.com.',
  'fontProviders.adobe.project': 'معرّف مشروع الويب',
  'fontProviders.adobe.projectHelp':
    'على fonts.adobe.com، افتح My Adobe Fonts ثم Web Projects. المعرّف هو الرمز القصير الظاهر بجانب مشروعك. وهو ليس كلمة مرور: كل صفحة تستخدم المشروع تعرضه. لا يطلب Stacki كلمة مرور Adobe أبدًا.',
  'fontProviders.adobe.projectPlaceholder': 'abc1234', // same
  'fontProviders.custom': 'لا يستطيع Stacki قراءة هذا المزوّد، لذا يتركه كما هو مكتوب. غيّره في الشيفرة.',
  'fontProviders.draft.package': 'اختر الحزمة التي يأتي منها الخط.',
  'fontProviders.draft.project': 'اكتب معرّف مشروع الويب الخاص بك في Adobe Fonts.',
  'fontProviders.freeCommercial': 'مجاني للاستخدام التجاري',
  'fontProviders.fromProvider': 'من {provider}',
  'fontProviders.package.add': 'إضافة حزمة…',
  'fontProviders.package.choose': 'اختر حزمة',
  'fontProviders.package.chooseFamily': 'اختر خطًا',
  'fontProviders.package.family': 'الخط',
  'fontProviders.package.familyHelp': 'الخطوط التي تعرّفها ورقة أنماط الحزمة.',
  'fontProviders.package.none': 'لا توجد حزم خطوط في هذا المشروع بعد.',
  'fontProviders.package.notInstalled': 'في package.json، لم تُثبّت بعد',
  'fontProviders.package.package': 'الحزمة',
  'fontProviders.package.packageHelp': 'حزم الخطوط التي يذكرها مشروعك في package.json. عند بناء الموقع، يقرأ Astro ملفات الخط من الحزمة.',
  'fontProviders.provider.googleicons': 'Google Icons', // same
  'fontProviders.support.mayNot': 'قد لا يكون مدعومًا',
  'fontProviders.support.missing': '{name} غير موجود في هذا الخط، لذا لا تأثير له.',
  'fontProviders.support.remove': 'إزالة {name}',
  'fontProviders.support.unknown': 'تعذّر التحقق مما يدعمه هذا الخط.',
} as const satisfies CatalogOf<MessageKey>;
