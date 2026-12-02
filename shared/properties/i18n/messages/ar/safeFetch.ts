// Arabic `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'هذا ليس عنوان ويب كاملًا. تحقق من الرابط والصقه مرة أخرى.',
  'safeFetch.badContentType.other': 'لم يُرجع هذا الرابط نوع البيانات الذي توقعه Stacki.',
  'safeFetch.badContentType.webPage': 'يفتح هذا الرابط صفحة ويب وليس ملف بيانات.',
  'safeFetch.badHeader': 'يحتوي مفتاح هذا الرابط على أحرف لا يمكن إرسالها. تحقق من قيمته في الإعدادات.',
  'safeFetch.badRedirect': 'يحوّل هذا الرابط Stacki إلى مكان لن يتبعه. استخدم العنوان النهائي بدلًا منه.',
  'safeFetch.badResponse': 'أرسل هذا الموقع ردًا لم يتمكن Stacki من قراءته.',
  'safeFetch.blockedAddress': 'يشير هذا الرابط إلى هذا الكمبيوتر أو إلى شبكة خاصة، لذلك لن يفتحه Stacki.',
  'safeFetch.blockedPort': 'يفتح Stacki الروابط على المنفذ الآمن القياسي فقط، أو على منفذ أعلى من 1023.',
  'safeFetch.blockedScheme': 'يفتح Stacki الروابط الآمنة التي تبدأ بـ https:// فقط.',
  'safeFetch.busy': 'يجلب Stacki الكثير من العناصر في وقت واحد. حاول مرة أخرى بعد قليل.',
  'safeFetch.connectFailure': 'تعذّر الوصول إلى هذا الموقع. تحقق من الرابط ومن اتصال هذا الكمبيوتر بالإنترنت.',
  'safeFetch.credentialsInAddress': 'أزل اسم المستخدم وكلمة المرور من الرابط. أرسل المفتاح في ترويسة بدلًا من ذلك.',
  'safeFetch.dnsFailure': 'لم يتمكن Stacki من العثور على هذا الموقع. تحقق من الرابط بحثًا عن أخطاء إملائية.',
  'safeFetch.httpStatus': 'ردّ هذا الموقع بخطأ ({status}).',
  'safeFetch.rateLimited': 'أرسل Stacki طلبات كثيرة جدًا إلى هذا الموقع. حاول مرة أخرى بعد قليل.',
  'safeFetch.timeout': 'لم يردّ هذا الموقع خلال {seconds} ثانية.',
  'safeFetch.tlsFailure': 'تعذّر التحقق من شهادة الأمان الخاصة بهذا الموقع، لذلك لم يفتحه Stacki.',
  'safeFetch.tooLarge': 'هذا الرد أكبر من {size}، وهو أكثر مما يقرؤه Stacki.',
  'safeFetch.tooManyRedirects': 'يعيد هذا الرابط التوجيه مرات كثيرة جدًا.',
} as const satisfies CatalogOf<MessageKey>;
