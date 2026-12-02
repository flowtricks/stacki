// Arabic `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'معرّف المنشور',
  'cmsFeed.idFrom.link': 'رابط المنشور',
  'cmsFeed.idFrom.title': 'عنوان المنشور',
  'cmsFeed.menu.open': 'فتح الموجز في المتصفح',
  'cmsFeed.menu.replace': 'استبدال الرابط…',
  'cmsFeed.notFeedSource': '{collection} ليس مصدر موجز.',
  'cmsFeed.pageWithoutFeed': 'هذه الصفحة لا تحدد موجزًا. الصق عنوان الموجز نفسه بدلًا من ذلك.',
  'cmsFeed.problem.badCharacter': 'يحتوي هذا الموجز على حرف غير مسموح به في الموجزات (السطر {line}، العمود {column}).',
  'cmsFeed.problem.declarations': 'يعلن هذا الموجز كيانات خاصة به، ولا يقرأها Stacki حفاظًا على الأمان.',
  'cmsFeed.problem.malformed': 'في هذا الموجز خطأ في الترميز (السطر {line}، العمود {column}).',
  'cmsFeed.problem.notFeed': 'يفتح هذا الرابط ملفًا، لكنه ليس موجز RSS أو Atom.',
  'cmsFeed.problem.notUtf8': 'هذا الموجز ليس نصًا صالحًا بترميز UTF-8.',
  'cmsFeed.problem.otherEncoding': 'هذا الموجز غير محفوظ بترميز UTF-8. اطلب من مالكه نشره بترميز UTF-8.',
  'cmsFeed.problem.tooBig': 'بنية هذا الموجز أكبر من أن تُقرأ بأمان (السطر {line}، العمود {column}).',
  'cmsFeed.problem.tooLarge': 'هذا الموجز أكبر من 5 MB.',
  'cmsFeed.problem.tooManyItems': 'يحتوي هذا الموجز على أكثر من 1,000 منشور.',
  'cmsFeed.refresh.done': {
    zero: 'تم تحديث الموجز: لا توجد منشورات.',
    one: 'تم تحديث الموجز: منشور واحد.',
    two: 'تم تحديث الموجز: منشوران.',
    few: 'تم تحديث الموجز: {count} منشورات.',
    many: 'تم تحديث الموجز: {count} منشورًا.',
    other: 'تم تحديث الموجز: {count} منشور.',
  },
  'cmsFeed.remove.tip': 'تُحذف النسخة المحفوظة من المنشورات أيضًا. يعيد التراجع كل شيء.',
  'cmsFeed.replace.action': 'استبدال',
  'cmsFeed.replace.title': 'استبدال رابط الموجز',
  'cmsFeed.step.address': 'عنوان الموجز أو الموقع',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'الموجز',
  'cmsFeed.step.chooseTip': 'يقدّم هذا الموقع {count} موجزات. اختر واحدًا.',
  'cmsFeed.step.find': 'البحث عن الموجز',
  'cmsFeed.step.idFrom': 'عناوين الصفحات من',
  'cmsFeed.step.itemsMax': 'المنشورات المراد الاحتفاظ بها',
  'cmsFeed.step.itemsMaxTip': 'أحدث المنشورات، حتى 200.',
  'cmsFeed.step.plainTextTip': 'تُحفظ المنشورات كنص عادي: يُستبعد تنسيقها.',
  'cmsFeed.step.postCount': {
    zero: 'لا توجد منشورات',
    one: 'منشور واحد',
    two: 'منشوران',
    few: '{count} منشورات',
    many: '{count} منشورًا',
    other: '{count} منشور',
  },
  'cmsFeed.step.preview': 'أول منشورات {title}',
  'cmsFeed.step.snapshot': 'حفظ نسخة في الموقع',
  'cmsFeed.step.snapshotTip': 'إذا تعذّر الوصول إلى الموجز عند بناء الموقع، تُستخدم هذه النسخة المحفوظة.',
  'cmsFeed.step.suggested': 'مقترح',
  'cmsFeed.undo.replace': 'استبدال رابط الموجز',
} as const satisfies CatalogOf<MessageKey>;
