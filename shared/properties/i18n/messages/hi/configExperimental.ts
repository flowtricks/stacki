// Hindi `configExperimental` strings (Settings > Config). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/configExperimental';

export const messages = {
  'configExperimental.chromeDevtools': 'Chrome DevTools वर्कस्पेस',
  'configExperimental.chromeDevtoolsHelp': 'प्रीव्यू के दौरान Chrome के डेवलपर टूल को बदलाव सीधे आपकी प्रोजेक्ट फ़ाइलों में सेव करने देता है।',
  'configExperimental.clientPrerender': 'लिंक किए पेज पहले से रेंडर करें',
  'configExperimental.clientPrerenderHelp':
    'समर्थित ब्राउज़र प्रीफ़ेच किए पेज पहले से पूरी तरह लोड कर लेते हैं, इसलिए वे तुरंत खुलते हैं। प्रीफ़ेच के साथ काम करता है।',
  'configExperimental.collectionStorage': 'कंटेंट स्टोर की फ़ाइलें',
  'configExperimental.collectionStorage.chunked': 'हिस्सों में बँटा',
  'configExperimental.collectionStorage.single': 'एक फ़ाइल',
  'configExperimental.collectionStorageHelp': 'बहुत बड़े कंटेंट स्टोर को छोटी फ़ाइलों में बाँटता है, उन होस्ट के लिए जो फ़ाइल का आकार सीमित करते हैं।',
  'configExperimental.contentIntellisense': 'कंटेंट एडिटर के संकेत',
  'configExperimental.contentIntellisenseHelp': 'Markdown जैसी कंटेंट फ़ाइलें लिखते समय कोड एडिटर फ़ील्ड सुझाते हैं।',
  'configExperimental.incrementalBuild': 'इंक्रीमेंटल बिल्ड',
  'configExperimental.incrementalBuildHelp': 'उन पेजों को छोड़ देता है जिनका डेटा और कोड पिछले बिल्ड के बाद नहीं बदला।',
  'configExperimental.legacyCollections': 'पुराने कंटेंट कलेक्शन',
  'configExperimental.legacyCollectionsHelp': 'Astro 4 के लिए लिखे कंटेंट कलेक्शन को, आपके उन्हें आगे ले जाने तक, चालू रखता है।',
  'configExperimental.parallelPrerender': 'कई कोर पर बिल्ड करें',
  'configExperimental.parallelPrerenderHelp': 'पेज एक साथ कई CPU कोर पर बनाता है। बड़ी साइटों के लिए तेज़ है, पर ज़्यादा मेमोरी लेता है।',
  'configExperimental.redirectPage': 'अपना रीडायरेक्ट पेज',
  'configExperimental.redirectPageHelp': 'रीडायरेक्ट से बनने वाले पेजों के लिए आपकी अपनी src/pages/3xx.astro इस्तेमाल करता है।',
  'configExperimental.svgOptimizer': 'SVG ऑप्टिमाइज़र',
  'configExperimental.svgOptimizerHelp': 'साइट बनते समय SVG फ़ाइलों को छोटा करता है। कोड के रूप में लिखा जाता है।',
} as const satisfies CatalogOf<MessageKey>;
