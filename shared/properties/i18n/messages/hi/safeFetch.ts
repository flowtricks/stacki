// Hindi `safeFetch` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/safeFetch';

export const messages = {
  'safeFetch.badAddress': 'यह पूरा वेब पता नहीं है। लिंक जाँचें और उसे दोबारा पेस्ट करें।',
  'safeFetch.badContentType.other': 'इस लिंक ने वह तरह का डेटा नहीं लौटाया जिसकी Stacki को उम्मीद थी।',
  'safeFetch.badContentType.webPage': 'यह लिंक एक वेब पेज खोलता है, डेटा फ़ाइल नहीं।',
  'safeFetch.badHeader': 'इस लिंक की कुंजी में ऐसे वर्ण हैं जो भेजे नहीं जा सकते। सेटिंग में उसका मान जाँचें।',
  'safeFetch.badRedirect': 'यह लिंक Stacki को ऐसी जगह भेजता है जहाँ वह नहीं जाएगा। इसके बजाय अंतिम पता इस्तेमाल करें।',
  'safeFetch.badResponse': 'उस वेबसाइट ने ऐसा जवाब भेजा जिसे Stacki पढ़ नहीं सका।',
  'safeFetch.blockedAddress': 'यह लिंक इसी कंप्यूटर या किसी निजी नेटवर्क की ओर इशारा करता है, इसलिए Stacki इसे नहीं खोलेगा।',
  'safeFetch.blockedPort': 'Stacki केवल मानक सुरक्षित पोर्ट पर, या 1023 से ऊपर के पोर्ट पर मौजूद लिंक खोलता है।',
  'safeFetch.blockedScheme': 'Stacki केवल https:// से शुरू होने वाले सुरक्षित लिंक खोलता है।',
  'safeFetch.busy': 'Stacki अभी एक साथ बहुत कुछ ला रहा है। थोड़ी देर बाद दोबारा कोशिश करें।',
  'safeFetch.connectFailure': 'उस वेबसाइट तक पहुँच नहीं हो सकी। लिंक जाँचें, और यह भी कि यह कंप्यूटर ऑनलाइन है।',
  'safeFetch.credentialsInAddress': 'लिंक से यूज़र नेम और पासवर्ड हटाएँ। कुंजी को इसके बजाय हेडर में भेजें।',
  'safeFetch.dnsFailure': 'Stacki को वह वेबसाइट नहीं मिली। लिंक में वर्तनी की गलतियाँ जाँचें।',
  'safeFetch.httpStatus': 'उस वेबसाइट ने त्रुटि के साथ जवाब दिया ({status})।',
  'safeFetch.rateLimited': 'Stacki ने उस वेबसाइट से बहुत बार अनुरोध किया। थोड़ी देर बाद दोबारा कोशिश करें।',
  'safeFetch.timeout': 'उस वेबसाइट ने {seconds} सेकंड में जवाब नहीं दिया।',
  'safeFetch.tlsFailure': 'उस वेबसाइट का सुरक्षा प्रमाणपत्र जाँचा नहीं जा सका, इसलिए Stacki ने उसे नहीं खोला।',
  'safeFetch.tooLarge': 'वह जवाब {size} से बड़ा है, जो Stacki की पढ़ने की सीमा से ज़्यादा है।',
  'safeFetch.tooManyRedirects': 'यह लिंक बहुत ज़्यादा बार रीडायरेक्ट करता है।',
} as const satisfies CatalogOf<MessageKey>;
