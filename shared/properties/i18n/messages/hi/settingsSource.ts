// Hindi `settingsSource` strings (review changes and the code view in Settings > Site and Redirects). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/settingsSource';

export const messages = {
  'settingsSource.label': '{file} का कोड',
  'settingsSource.readOnly': 'सिर्फ़ पढ़ने के लिए',
  'settingsSource.readOnlyHelp': 'Stacki अभी इस फ़ाइल को सुरक्षित रूप से सेव नहीं कर सकता, इसलिए यह पढ़ने के लिए दिखाई गई है।',
  'settingsSource.revert': 'बदलाव छोड़ें',
  'settingsSource.review.added': 'जोड़ी गई पंक्तियाँ',
  'settingsSource.review.creates': '{file} बनाता है',
  'settingsSource.review.edits': '{file}, पंक्ति {line} से',
  'settingsSource.review.more': { one: '{count} और पंक्ति', other: '{count} और पंक्तियाँ' },
  'settingsSource.review.removed': 'हटाई गई पंक्तियाँ',
  'settingsSource.review.same': 'कुछ बदलने की ज़रूरत नहीं: फ़ाइल में पहले से यही लिखा है।',
  'settingsSource.save': 'सेव करें',
} as const satisfies CatalogOf<MessageKey>;
