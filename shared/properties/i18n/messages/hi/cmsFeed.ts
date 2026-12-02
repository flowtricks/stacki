// Hindi `cmsFeed` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsFeed';

export const messages = {
  'cmsFeed.format.atom': 'Atom', // same
  'cmsFeed.format.rdf': 'RSS 1.0', // same
  'cmsFeed.format.rss': 'RSS', // same
  'cmsFeed.idFrom.guid': 'पोस्ट आईडी',
  'cmsFeed.idFrom.link': 'पोस्ट का लिंक',
  'cmsFeed.idFrom.title': 'पोस्ट का शीर्षक',
  'cmsFeed.menu.open': 'फ़ीड को ब्राउज़र में खोलें',
  'cmsFeed.menu.replace': 'लिंक बदलें…',
  'cmsFeed.notFeedSource': '{collection} फ़ीड सोर्स नहीं है।',
  'cmsFeed.pageWithoutFeed': 'यह पेज किसी फ़ीड का नाम नहीं बताता। इसके बजाय फ़ीड का अपना पता पेस्ट करें।',
  'cmsFeed.problem.badCharacter': 'इस फ़ीड में ऐसा वर्ण है जो फ़ीड में मान्य नहीं है (लाइन {line}, कॉलम {column})।',
  'cmsFeed.problem.declarations': 'यह फ़ीड अपनी एंटिटी खुद घोषित करती है, जिन्हें Stacki सुरक्षा के लिए नहीं पढ़ता।',
  'cmsFeed.problem.malformed': 'इस फ़ीड की मार्कअप में गलती है (लाइन {line}, कॉलम {column})।',
  'cmsFeed.problem.notFeed': 'यह लिंक एक फ़ाइल खोलता है, लेकिन RSS या Atom फ़ीड नहीं।',
  'cmsFeed.problem.notUtf8': 'यह फ़ीड मान्य UTF-8 टेक्स्ट नहीं है।',
  'cmsFeed.problem.otherEncoding': 'यह फ़ीड UTF-8 टेक्स्ट में सेव नहीं है। इसके मालिक से इसे UTF-8 में प्रकाशित करने को कहें।',
  'cmsFeed.problem.tooBig': 'इस फ़ीड की बनावट सुरक्षित रूप से पढ़ने के लिए बहुत बड़ी है (लाइन {line}, कॉलम {column})।',
  'cmsFeed.problem.tooLarge': 'यह फ़ीड 5 MB से बड़ी है।',
  'cmsFeed.problem.tooManyItems': 'इस फ़ीड में 1,000 से ज़्यादा पोस्ट हैं।',
  'cmsFeed.refresh.done': {
    one: 'फ़ीड अपडेट हुई: {count} पोस्ट।',
    other: 'फ़ीड अपडेट हुई: {count} पोस्ट।',
  },
  'cmsFeed.remove.tip': 'पोस्ट की सेव की हुई कॉपी भी हट जाएगी। पूर्ववत करने पर सब कुछ वापस आ जाता है।',
  'cmsFeed.replace.action': 'बदलें',
  'cmsFeed.replace.title': 'फ़ीड का लिंक बदलें',
  'cmsFeed.step.address': 'फ़ीड या वेबसाइट का पता',
  'cmsFeed.step.addressPlaceholder': 'https://example.com/feed.xml', // same
  'cmsFeed.step.chooseFeed': 'फ़ीड',
  'cmsFeed.step.chooseTip': 'यह वेबसाइट {count} फ़ीड देती है। एक चुनें।',
  'cmsFeed.step.find': 'फ़ीड खोजें',
  'cmsFeed.step.idFrom': 'पेज के पते यहाँ से लें',
  'cmsFeed.step.itemsMax': 'रखने के लिए पोस्ट',
  'cmsFeed.step.itemsMaxTip': 'सबसे नई पोस्ट, अधिकतम 200।',
  'cmsFeed.step.plainTextTip': 'पोस्ट सादे टेक्स्ट के रूप में रखी जाती हैं: उनकी फ़ॉर्मैटिंग छोड़ दी जाती है।',
  'cmsFeed.step.postCount': {
    one: '{count} पोस्ट',
    other: '{count} पोस्ट',
  },
  'cmsFeed.step.preview': '{title} की पहली पोस्ट',
  'cmsFeed.step.snapshot': 'साइट में एक कॉपी सेव करें',
  'cmsFeed.step.snapshotTip': 'अगर साइट बनते समय फ़ीड तक पहुँचा न जा सके, तो यह सेव की हुई कॉपी इस्तेमाल होती है।',
  'cmsFeed.step.suggested': 'सुझाया गया',
  'cmsFeed.undo.replace': 'फ़ीड का लिंक बदलें',
} as const satisfies CatalogOf<MessageKey>;
