// Hindi `siteHosting` strings (Settings > Site, the Hosting rows). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/siteHosting';

export const messages = {
  'siteHosting.adapter.fromHost': 'जहाँ आप पब्लिश करते हैं',
  'siteHosting.adapterOther':
    'यह एडाप्टर उन एडाप्टर में से नहीं है जिन्हें Stacki इंस्टॉल करता है, इसलिए इसे जैसा लिखा है वैसा ही रखा गया है। इसे कोड में बदलें।',
  'siteHosting.done.adapter': 'होस्टिंग एडाप्टर {adapter} पर सेट किया गया।',
  'siteHosting.done.adapterServer': '{adapter} जोड़ा गया। अब पेज हर विज़िट पर बनाए जाते हैं, जब तक वे कुछ और न कहें।',
  'siteHosting.done.mode': 'होस्टिंग मोड {mode} पर सेट किया गया।',
  'siteHosting.done.noAdapter': 'होस्टिंग एडाप्टर हटाया गया।',
  'siteHosting.error.adapterOther': 'इस साइट का एडाप्टर उन एडाप्टर में से नहीं है जिन्हें Stacki इंस्टॉल करता है। इसे कोड में बदलें।',
  'siteHosting.error.changed': 'इस समीक्षा के बाद astro.config बदल गया है। नया देखने के लिए फिर से चुनें।',
  'siteHosting.error.configCode': '{file} इस तरह लिखा है कि Stacki उसे सुरक्षित रूप से नहीं बदल सकता। होस्टिंग को कोड में बदलें।',
  'siteHosting.error.install': '{package} पैकेज इंस्टॉल नहीं हो सका, इसलिए कुछ नहीं बदला।',
  'siteHosting.error.noConfig': 'इस साइट में बदलने के लिए कोई astro.config फ़ाइल नहीं है।',
  'siteHosting.error.remove': '{package} पैकेज हटाया नहीं जा सका, इसलिए वह अब भी इंस्टॉल है। उसे पैकेज में हटाएँ।',
  'siteHosting.error.unchanged': 'साइट पहले से इसी तरह सेट है।',
  'siteHosting.error.undo': 'होस्टिंग का वह बदलाव पूर्ववत नहीं किया जा सका। हो सकता है तब से astro.config बदल गया हो।',
  'siteHosting.error.write': 'astro.config लिखा नहीं जा सका, इसलिए वह जैसा था वैसा ही है।',
  'siteHosting.impact.needsPaths': 'इन पेजों को एक बार बनाने से पहले उनके पतों की सूची (getStaticPaths) चाहिए:',
  'siteHosting.impact.serverStays': 'ये पेज अब भी हर विज़िट पर बनते हैं, जो तभी काम करता है जब साइट में एडाप्टर हो:',
  'siteHosting.impact.serverStops': 'ये पेज हर विज़िट पर बनते हैं और एडाप्टर के बिना काम करना बंद कर देंगे:',
  'siteHosting.impact.toServer': 'ये पेज हर विज़िट पर बनाए जाएँगे:',
  'siteHosting.impact.toStatic': 'ये पेज एक बार बनाए जाएँगे:',
  'siteHosting.review.install': '{package} पैकेज इंस्टॉल करता है।',
  'siteHosting.review.remove': '{package} पैकेज भी हटाएँ',
  'siteHosting.review.removeHelp': 'इसे चालू न करने पर यह रखा जाता है, क्योंकि हो सकता है दूसरा कोड इसे इस्तेमाल करता हो। इसे बाद में पैकेज में हटा सकते हैं।',
  'siteHosting.review.undo': 'पूर्ववत करने पर astro.config वापस आ जाता है।',
  'siteHosting.review.undoInstalled': 'पूर्ववत करने पर astro.config वापस आ जाता है। पैकेज इंस्टॉल रहता है।',
  'siteHosting.review.undoRemoved': 'पूर्ववत करने पर astro.config वापस आ जाता है, लेकिन हटाया गया पैकेज वापस नहीं आता: उसे पैकेज में फिर से जोड़ें।',
  'siteHosting.unavailable': 'होस्टिंग Stacki Desktop में बदली जाती है।',
  'siteHosting.undo.adapter': 'होस्टिंग एडाप्टर बदलें',
  'siteHosting.undo.mode': 'होस्टिंग मोड बदलें',
} as const satisfies CatalogOf<MessageKey>;
