// Hindi `configSection` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSection';

export const messages = {
  'configSection.close': 'बंद करें',
  'configSection.cluster.bodyLimits': 'अनुरोध आकार की सीमाएँ',
  'configSection.cluster.browserTargets': 'ब्राउज़र लक्ष्य',
  'configSection.cluster.buildOutput': 'बिल्ड आउटपुट',
  'configSection.cluster.building': 'बिल्ड',
  'configSection.cluster.codeBlocks': 'कोड ब्लॉक',
  'configSection.cluster.dependencies': 'डिपेंडेंसी',
  'configSection.cluster.devServer': 'डेव सर्वर',
  'configSection.cluster.elsewhere': 'अन्य स्क्रीन पर सेट',
  'configSection.cluster.folders': 'फ़ोल्डर',
  'configSection.cluster.layoutFit': 'लेआउट और फ़िट',
  'configSection.cluster.plugins': 'प्लगइन',
  'configSection.cluster.remoteImages': 'रिमोट इमेज',
  'configSection.done': 'हो गया',
  'configSection.inSection': '{section} में',
  'configSection.more': 'और विकल्प',
  'configSection.pending': {
    one: '{count} बदलाव की समीक्षा करनी है',
    other: '{count} बदलावों की समीक्षा करनी है',
  },
  'configSection.reset': 'सेक्शन रीसेट करें',
  'configSection.resetHelp': 'यहाँ सेट हर विकल्प को Astro के डिफ़ॉल्ट पर वापस लाता है। सहेजने से पहले आप बदलाव की समीक्षा करते हैं।',
  'configSection.summary.code': '{label} कोड में सेट है',
  'configSection.summary.default': 'डिफ़ॉल्ट',
  'configSection.summary.entries': {
    one: '{label}: {count} प्रविष्टि',
    other: '{label}: {count} प्रविष्टियाँ',
  },
  'configSection.summary.imageDomains': {
    one: '{count} साइट से रिमोट इमेज',
    other: '{count} साइटों से रिमोट इमेज',
  },
  'configSection.summary.listMore': '{first} +{count}', // same
  'configSection.summary.locales': {
    one: '{count} भाषा',
    other: '{count} भाषाएँ',
  },
  'configSection.summary.more': '+{count} और',
  'configSection.summary.off': '{label} बंद',
  'configSection.summary.on': '{label} चालू',
  'configSection.summary.value': '{label}: {value}', // same
  'configSection.tooMany': 'ये एक बार में सहेजे जा सकने वाले बदलावों से ज़्यादा हैं। पहले कुछ के लिए हो गया दबाएँ, फिर बाकी के लिए।',
} as const satisfies CatalogOf<MessageKey>;
