// Arabic `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'أكبر طلب نموذج أو إجراء',
  'configServer.actionBodySizeHelp': 'أكبر قدر من البيانات، بالبايت، يجوز لنموذج أو إجراء إرساله إلى صفحة تُنشأ عند الطلب. الافتراضي 1 MB.',
  'configServer.allowedDomains': 'مضيفات التحويل المسموحة',
  'configServer.allowedDomainsHelp': 'مضيفات يجوز لوكيل أمام موقعك ذكرها عند تحويل الطلبات. تُكتب كشيفرة.',
  'configServer.allowedHosts': 'عناوين المعاينة المسموحة',
  'configServer.allowedHostsHelp': 'أسماء أخرى يجوز فتح المعاينة بها، مثل mysite.test. مطلوب حين يحوّل نفق أو وكيل الطلبات إليها.',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'يضيف سياسة تخبر المتصفحات أي النصوص البرمجية والأنماط يجوز تشغيلها. السياسات التفصيلية تُكتب كشيفرة.',
  'configServer.envSchemaHelp': 'متغيّرات البيئة التي يتوقعها موقعك، بالاسم. تبقى أنواعها وقيمها في الشيفرة وملفات .env.',
  'configServer.headers': 'ترويسات المعاينة',
  'configServer.headersHelp': 'ترويسات HTTP إضافية ترسلها المعاينة مع كل صفحة. تُكتب كشيفرة.',
  'configServer.islandBodySize': 'أكبر طلب لجزيرة خادم',
  'configServer.islandBodySizeHelp': 'أكبر قدر من البيانات، بالبايت، يجوز لجزيرة خادم إرجاعه. الافتراضي 1 MB.',
  'configServer.open': 'فتح تبويب متصفح',
  'configServer.openHelp': 'يفتح متصفحك عند بدء خادم Astro نفسه. معاينة Stacki لا تحتاج إلى ذلك.',
  'configServer.toolbarPlacement': 'موضع شريط الأدوات',
  'configServer.toolbarPlacement.center': 'أسفل الوسط',
  'configServer.toolbarPlacement.left': 'أسفل اليسار',
  'configServer.toolbarPlacement.right': 'أسفل اليمين',
  'configServer.toolbarPlacementHelp': 'أين يوجد شريط أدوات Astro في المعاينة.',
  'configServer.validateSecrets': 'فحص الأسرار عند البدء',
  'configServer.validateSecretsHelp': 'يتحقق من وجود المتغيّرات السرية عند بدء الموقع، لا فقط حين تستخدمها صفحة.',
} as const satisfies CatalogOf<MessageKey>;
