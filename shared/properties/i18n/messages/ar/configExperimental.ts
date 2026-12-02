// Arabic `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'مساحة عمل Chrome DevTools',
  'configExperimental.chromeDevtoolsHelp': 'يتيح لأدوات المطوّرين في Chrome حفظ التعديلات مباشرة في ملفات مشروعك أثناء المعاينة.',
  'configExperimental.clientPrerender': 'عرض مسبق للصفحات المرتبطة',
  'configExperimental.clientPrerenderHelp': 'تحمّل المتصفحات المدعومة الصفحات المحمَّلة مسبقًا بالكامل مقدّمًا، فتُفتح فورًا. يعمل مع التحميل المسبق.',
  'configExperimental.collectionStorage': 'ملفات مخزن المحتوى',
  'configExperimental.collectionStorage.chunked': 'مقسَّم إلى أجزاء',
  'configExperimental.collectionStorage.single': 'ملف واحد',
  'configExperimental.collectionStorageHelp': 'يقسّم مخزن محتوى كبيرًا جدًا إلى ملفات أصغر، لمزوّدي الاستضافة الذين يحدّون حجم الملف.',
  'configExperimental.contentIntellisense': 'تلميحات محرّر المحتوى',
  'configExperimental.contentIntellisenseHelp': 'تقترح محرّرات الشيفرة الحقول أثناء كتابتك ملفات المحتوى مثل Markdown.',
  'configExperimental.incrementalBuild': 'بناء تدريجي',
  'configExperimental.incrementalBuildHelp': 'يتخطى الصفحات التي لم تتغيّر بياناتها وشيفرتها منذ آخر بناء.',
  'configExperimental.legacyCollections': 'مجموعات المحتوى القديمة',
  'configExperimental.legacyCollectionsHelp': 'يُبقي مجموعات المحتوى المكتوبة لـ Astro 4 تعمل أثناء نقلك لها.',
  'configExperimental.parallelPrerender': 'البناء على عدة أنوية',
  'configExperimental.parallelPrerenderHelp': 'يبني الصفحات على عدة أنوية معالج في وقت واحد. أسرع للمواقع الكبيرة، لكنه يستهلك ذاكرة أكثر.',
  'configExperimental.redirectPage': 'صفحة إعادة توجيه مخصّصة',
  'configExperimental.redirectPageHelp': 'يستخدم ملف src/pages/3xx.astro الخاص بك للصفحات التي تنشئها إعادة التوجيه.',
  'configExperimental.svgOptimizer': 'مُحسِّن SVG',
  'configExperimental.svgOptimizerHelp': 'يصغّر ملفات SVG عند بناء الموقع. يُكتب كشيفرة.',
} as const satisfies CatalogOf<MessageKey>;
