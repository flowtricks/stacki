// Hindi `fontOrigins` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/fontOrigins';

export const messages = {
  'fontOrigins.adobe.load': 'इसके फ़ॉन्ट दिखाएँ',
  'fontOrigins.adobe.notFound': 'Adobe Fonts में इस ID वाला कोई प्रकाशित वेब प्रोजेक्ट नहीं है। ID जाँचें, और fonts.adobe.com पर प्रोजेक्ट प्रकाशित करें।',
  'fontOrigins.adobe.project': 'वेब प्रोजेक्ट ID',
  'fontOrigins.adobe.projectHelp':
    'fonts.adobe.com पर My Adobe Fonts खोलें, फिर Web Projects। ID वह छोटा कोड है जो आपके प्रोजेक्ट के साथ दिखता है। यह पासवर्ड नहीं है: प्रोजेक्ट इस्तेमाल करने वाला हर पेज इसे दिखाता है। Stacki कभी आपका Adobe पासवर्ड नहीं माँगता।',
  'fontOrigins.adobe.projectPlaceholder': 'abc1234', // same
  'fontOrigins.custom': 'Stacki इस प्रदाता को पढ़ नहीं सकता, इसलिए इसे जैसा लिखा है वैसा ही छोड़ देता है। इसे कोड में बदलें।',
  'fontOrigins.draft.package': 'वह पैकेज चुनें जिससे फ़ॉन्ट आता है।',
  'fontOrigins.draft.project': 'अपने Adobe Fonts वेब प्रोजेक्ट की ID टाइप करें।',
  'fontOrigins.freeCommercial': 'व्यावसायिक उपयोग के लिए मुफ़्त',
  'fontOrigins.fromProvider': '{provider} से',
  'fontOrigins.package.add': 'पैकेज जोड़ें…',
  'fontOrigins.package.choose': 'पैकेज चुनें',
  'fontOrigins.package.chooseFamily': 'फ़ॉन्ट चुनें',
  'fontOrigins.package.family': 'फ़ॉन्ट',
  'fontOrigins.package.familyHelp': 'पैकेज की स्टाइलशीट में घोषित फ़ॉन्ट।',
  'fontOrigins.package.none': 'इस प्रोजेक्ट में अभी कोई फ़ॉन्ट पैकेज नहीं है।',
  'fontOrigins.package.notInstalled': 'package.json में है, अभी इंस्टॉल नहीं हुआ',
  'fontOrigins.package.package': 'पैकेज',
  'fontOrigins.package.packageHelp':
    'फ़ॉन्ट पैकेज जो आपका प्रोजेक्ट package.json में सूचीबद्ध करता है। साइट बनते समय Astro फ़ॉन्ट की फ़ाइलें पैकेज से पढ़ता है।',
  'fontOrigins.provider.googleicons': 'Google Icons', // same
  'fontOrigins.support.mayNot': 'शायद समर्थित न हो',
  'fontOrigins.support.missing': '{name} इस फ़ॉन्ट में नहीं है, इसलिए इसका कोई असर नहीं होता।',
  'fontOrigins.support.remove': '{name} हटाएँ',
  'fontOrigins.support.unknown': 'यह जाँच नहीं हो सकी कि यह फ़ॉन्ट क्या समर्थित करता है।',
} as const satisfies CatalogOf<MessageKey>;
