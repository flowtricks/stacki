// Hindi `configServer` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configServer';

export const messages = {
  'configServer.actionBodySize': 'सबसे बड़ा फ़ॉर्म या एक्शन अनुरोध',
  'configServer.actionBodySizeHelp':
    'माँगे जाने पर बनने वाले पेज को कोई फ़ॉर्म या एक्शन ज़्यादा से ज़्यादा कितना डेटा, बाइट में, भेज सकता है। डिफ़ॉल्ट 1 MB है।',
  'configServer.allowedDomains': 'अनुमत फ़ॉरवर्डिंग होस्ट',
  'configServer.allowedDomainsHelp': 'वे होस्ट जिनका नाम आपकी साइट के आगे लगा प्रॉक्सी अनुरोध फ़ॉरवर्ड करते समय ले सकता है। कोड के रूप में लिखे जाते हैं।',
  'configServer.allowedHosts': 'अनुमत प्रीव्यू पते',
  'configServer.allowedHostsHelp': 'दूसरे नाम जिनसे प्रीव्यू खोला जा सकता है, जैसे mysite.test। तब ज़रूरी है जब कोई टनल या प्रॉक्सी उस पर फ़ॉरवर्ड करे।',
  'configServer.csp': 'Content Security Policy', // same
  'configServer.cspHelp': 'एक नीति जोड़ता है जो ब्राउज़र को बताती है कि कौन-सी स्क्रिप्ट और स्टाइल चल सकती हैं। विस्तृत नीतियाँ कोड के रूप में लिखी जाती हैं।',
  'configServer.envSchemaHelp': 'वे एनवायरनमेंट वेरिएबल जिनकी आपकी साइट को उम्मीद है, नाम से। उनके प्रकार और वैल्यू कोड और .env फ़ाइलों में रहते हैं।',
  'configServer.headers': 'प्रीव्यू हेडर',
  'configServer.headersHelp': 'अतिरिक्त HTTP हेडर जो प्रीव्यू हर पेज के साथ भेजता है। कोड के रूप में लिखे जाते हैं।',
  'configServer.islandBodySize': 'सबसे बड़ा सर्वर आइलैंड अनुरोध',
  'configServer.islandBodySizeHelp': 'कोई सर्वर आइलैंड ज़्यादा से ज़्यादा कितना डेटा, बाइट में, वापस भेज सकता है। डिफ़ॉल्ट 1 MB है।',
  'configServer.open': 'ब्राउज़र टैब खोलें',
  'configServer.openHelp': 'जब Astro का अपना सर्वर शुरू होता है तब आपका ब्राउज़र खोलता है। Stacki के प्रीव्यू को इसकी ज़रूरत नहीं।',
  'configServer.toolbarPlacement': 'टूलबार की जगह',
  'configServer.toolbarPlacement.center': 'नीचे बीच में',
  'configServer.toolbarPlacement.left': 'नीचे बाएँ',
  'configServer.toolbarPlacement.right': 'नीचे दाएँ',
  'configServer.toolbarPlacementHelp': 'प्रीव्यू में Astro का टूलबार कहाँ रहता है।',
  'configServer.validateSecrets': 'शुरू होते समय सीक्रेट जाँचें',
  'configServer.validateSecretsHelp': 'जाँचता है कि साइट शुरू होते समय गोपनीय वेरिएबल मौजूद हैं, सिर्फ़ तब नहीं जब कोई पेज उनका उपयोग करे।',
} as const satisfies CatalogOf<MessageKey>;
