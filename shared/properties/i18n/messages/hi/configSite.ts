// Hindi `configSite` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configSite';

export const messages = {
  'configSite.buildAssets': 'एसेट फ़ोल्डर का नाम',
  'configSite.buildAssetsHelp': 'वह फ़ोल्डर जिसमें बने हुए स्टाइल और स्क्रिप्ट जाते हैं, जैसे _astro। इसे तभी बदलें जब आपके होस्ट को दूसरा नाम चाहिए।',
  'configSite.buildConcurrency': 'एक साथ बनने वाले पेज',
  'configSite.buildConcurrencyHelp': 'कितने पेज साथ-साथ बनते हैं। इसे 1 पर रहने दें, जब तक बिल्ड धीमे न हों और आपके कंप्यूटर में फ़ालतू मेमोरी न हो।',
  'configSite.buildRedirects': 'रीडायरेक्ट पेज बनाएँ',
  'configSite.buildRedirectsHelp': 'साइट बनते समय हर रीडायरेक्ट के लिए एक छोटा पेज बनाता है। अगर आपका होस्ट रीडायरेक्ट खुद संभालता है तो इसे बंद करें।',
  'configSite.cacheDir': 'कैश फ़ोल्डर',
  'configSite.cacheDirHelp': 'वह जगह जहाँ Astro बिल्ड के बीच फ़ाइलें रखता है ताकि अगला बिल्ड तेज़ हो।',
  'configSite.compressHtml': 'HTML कंप्रेस करें',
  'configSite.compressHtml.jsx': 'शब्दों के बीच खाली जगह रखें',
  'configSite.compressHtmlHelp': 'आपके पेजों के HTML से फ़ालतू खाली जगह हटाता है ताकि वे थोड़ा तेज़ लोड हों।',
  'configSite.integrationsHelp': 'वे ऐड-ऑन जो Astro को बढ़ाते हैं, जैसे साइटमैप या React।',
  'configSite.outDir': 'बिल्ड फ़ोल्डर',
  'configSite.outDirHelp': 'वह जगह जहाँ बनी हुई साइट सेव होती है, जैसे ./dist। यही पब्लिश होता है।',
  'configSite.prerenderConflict': 'जब दो पेजों का पता एक ही हो',
  'configSite.prerenderConflict.error': 'बिल्ड रोकें',
  'configSite.prerenderConflict.ignore': 'अनदेखा करें',
  'configSite.prerenderConflict.warn': 'चेतावनी देकर आगे बढ़ें',
  'configSite.prerenderConflictHelp': 'जब पहले से बने पेज और माँगे जाने पर बनने वाले पेज का पता एक ही हो तो क्या होता है।',
  'configSite.publicDir': 'सार्वजनिक फ़ोल्डर',
  'configSite.publicDirHelp': 'यहाँ की फ़ाइलें जैसी हैं वैसी ही साइट में कॉपी होती हैं, जैसे favicon.ico या robots.txt।',
  'configSite.redirectsHelp': 'ऐसे पते जो विज़िटर को दूसरे पेजों पर भेजते हैं।',
  'configSite.root': 'प्रोजेक्ट फ़ोल्डर',
  'configSite.rootHelp': 'वह फ़ोल्डर जिसे Astro प्रोजेक्ट मानता है। Stacki प्रोजेक्ट को उसके अपने फ़ोल्डर से खोलता है।',
  'configSite.scopedStyleStrategy': 'कॉम्पोनेंट स्टाइल का तरीका',
  'configSite.scopedStyleStrategy.attribute': 'डेटा एट्रिब्यूट',
  'configSite.scopedStyleStrategy.class': 'क्लास के नाम',
  'configSite.scopedStyleStrategy.where': 'कम प्राथमिकता वाले सिलेक्टर',
  'configSite.scopedStyleStrategyHelp':
    'Astro किसी कॉम्पोनेंट की स्टाइल को उसी कॉम्पोनेंट तक कैसे सीमित रखता है। इसे तभी बदलें जब स्टाइल अनपेक्षित रूप से एक-दूसरे को ओवरराइड करें।',
  'configSite.srcDir': 'सोर्स फ़ोल्डर',
  'configSite.srcDirHelp': 'वह जगह जहाँ आपके पेज, कॉम्पोनेंट और लेआउट रहते हैं, जैसे ./src।',
} as const satisfies CatalogOf<MessageKey>;
