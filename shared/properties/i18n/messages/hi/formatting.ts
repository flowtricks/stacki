// Hindi `formatting` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/formatting';

export const messages = {
  'formatting.action.addAstroSupport': 'Prettier में Astro सपोर्ट जोड़ें',
  'formatting.astro.added': 'Prettier अब .astro फ़ाइलों को फ़ॉर्मैट करता है।',
  'formatting.astro.adding': 'Prettier में Astro सपोर्ट जोड़ा जा रहा है…',
  'formatting.astro.copy': 'पंक्तियाँ कॉपी करें',
  'formatting.astro.failed': 'Stacki Prettier में Astro सपोर्ट नहीं जोड़ सका।',
  'formatting.astro.failedDetail': 'Stacki Prettier में Astro सपोर्ट नहीं जोड़ सका: {detail}',
  'formatting.astro.manualBody':
    'यह Prettier कॉन्फ़िग कोड के रूप में लिखा है, इसलिए Stacki इसे आप पर छोड़ता है। इसमें ये पंक्तियाँ जोड़ें, फिर दोबारा फ़ॉर्मैट करें।',
  'formatting.astro.manualTitle': 'ये पंक्तियाँ {file} में जोड़ें',
  'formatting.choice.none': 'कोई फ़ॉर्मैटर नहीं',
  'formatting.choice.notInstalled': 'इस प्रोजेक्ट में इंस्टॉल नहीं है',
  'formatting.choice.project': 'इस प्रोजेक्ट से',
  'formatting.choice.projectDetected': 'इस प्रोजेक्ट से ({formatter})',
  'formatting.choice.projectNothing': 'इस प्रोजेक्ट से (कोई नहीं मिला)',
  'formatting.create.label': 'फ़ॉर्मैटर',
  'formatting.formatterFallback': 'फ़ॉर्मैटर',
  'formatting.reason.astroSupport': '.astro फ़ाइलें फ़ॉर्मैट करने के लिए Prettier को अपने Astro प्लगइन की ज़रूरत है।',
  'formatting.reason.notInstalled': '{formatter} इस प्रोजेक्ट में इंस्टॉल नहीं है। इसे इंस्टॉल करें, फिर फिर कोशिश करें।',
  'formatting.reason.other': 'यह प्रोजेक्ट {formatter} से फ़ॉर्मैट होता है, जिसे Stacki अभी नहीं चला सकता।',
  'formatting.reason.setting': 'इस प्रोजेक्ट के लिए फ़ॉर्मैट सेटिंग > एडिटर सेटिंग में बंद है।',
  'formatting.settings.formatter.info': 'इस प्रोजेक्ट में इंस्टॉल फ़ॉर्मैटर से, उसकी अपनी सेटिंग के साथ कोड फ़ॉर्मैट करता है। शॉर्टकट: {shortcut}।',
  'formatting.settings.formatter.label': 'फ़ॉर्मैटर',
  'formatting.settings.saveFailed': 'Stacki फ़ॉर्मैटर सेटिंग सेव नहीं कर सका।',
  'formatting.settings.unreadable': 'प्रोजेक्ट की फ़ॉर्मैटर सेटिंग पढ़ी नहीं जा सकी, इसलिए डिफ़ॉल्ट इस्तेमाल हो रहे हैं। यहाँ बदलाव करने पर वह बदल जाएगी।',
} as const satisfies CatalogOf<MessageKey>;
