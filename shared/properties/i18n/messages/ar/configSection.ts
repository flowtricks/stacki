// Arabic `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'إغلاق',
  'configSection.cluster.bodyLimits': 'حدود حجم الطلبات',
  'configSection.cluster.browserTargets': 'المتصفحات المستهدفة',
  'configSection.cluster.buildOutput': 'مخرجات البناء',
  'configSection.cluster.building': 'البناء',
  'configSection.cluster.codeBlocks': 'مقاطع الكود',
  'configSection.cluster.dependencies': 'التبعيات',
  'configSection.cluster.devServer': 'خادم التطوير',
  'configSection.cluster.elsewhere': 'يُضبط في شاشات أخرى',
  'configSection.cluster.folders': 'المجلدات',
  'configSection.cluster.layoutFit': 'التخطيط والملاءمة',
  'configSection.cluster.plugins': 'الإضافات',
  'configSection.cluster.remoteImages': 'الصور البعيدة',
  'configSection.done': 'تم',
  'configSection.inSection': 'في {section}',
  'configSection.more': 'خيارات إضافية',
  'configSection.pending': {
    zero: '{count} تغيير للمراجعة',
    one: '{count} تغيير للمراجعة',
    two: '{count} تغييران للمراجعة',
    few: '{count} تغييرات للمراجعة',
    many: '{count} تغييرًا للمراجعة',
    other: '{count} تغيير للمراجعة',
  },
  'configSection.reset': 'إعادة ضبط القسم',
  'configSection.resetHelp': 'يعيد كل خيار مضبوط هنا إلى القيمة الافتراضية في Astro. تراجع التغيير قبل حفظه.',
  'configSection.summary.code': '{label} مضبوط في الكود',
  'configSection.summary.default': 'افتراضي',
  'configSection.summary.entries': {
    zero: '{label}: {count} إدخال',
    one: '{label}: {count} إدخال',
    two: '{label}: {count} إدخالان',
    few: '{label}: {count} إدخالات',
    many: '{label}: {count} إدخالًا',
    other: '{label}: {count} إدخال',
  },
  'configSection.summary.imageDomains': {
    zero: 'صور بعيدة من {count} موقع',
    one: 'صور بعيدة من {count} موقع',
    two: 'صور بعيدة من {count} موقعين',
    few: 'صور بعيدة من {count} مواقع',
    many: 'صور بعيدة من {count} موقعًا',
    other: 'صور بعيدة من {count} موقع',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    zero: '{count} لغة',
    one: '{count} لغة',
    two: '{count} لغتان',
    few: '{count} لغات',
    many: '{count} لغة',
    other: '{count} لغة',
  },
  'configSection.summary.more': '+{count} أخرى',
  'configSection.summary.off': '{label} متوقف',
  'configSection.summary.on': '{label} قيد التشغيل',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'هذه تغييرات أكثر مما يتسع له حفظ واحد. اضغط «تم» لبعضها أولًا، ثم للباقي.',
} as const satisfies CatalogOf<MessageKey>;
