// Hindi `cmsSources` strings (where a CMS collection's rows come from, read-only tables, Refresh). Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/cmsSources';

export const messages = {
  'cmsSources.backend.parserFailed': '{collection} को पढ़ा नहीं जा सका: {detail}',
  'cmsSources.backend.readOnly': '{collection} यहाँ सिर्फ़ पढ़ने के लिए है।',
  'cmsSources.kind.codeLoader': 'कोड से बना',
  'cmsSources.kind.connectedCms': 'जुड़ा हुआ CMS',
  'cmsSources.kind.contentCollection': 'कलेक्शन',
  'cmsSources.kind.csvFile': 'स्प्रेडशीट फ़ाइल (CSV)',
  'cmsSources.kind.dataFile': 'डेटा फ़ाइल',
  'cmsSources.kind.restApi': 'API (JSON लिंक)',
  'cmsSources.kind.rssFeed': 'ब्लॉग या न्यूज़ फ़ीड (RSS)',
  'cmsSources.kind.sheetLink': 'Google Sheet या CSV लिंक',
  'cmsSources.readOnly.builtByCode': 'इस साइट का कोड ये पंक्तियाँ बनाता है, इसलिए इन्हें यहाँ बदला नहीं जा सकता।',
  'cmsSources.readOnly.differsFromBuild': 'आपकी साइट इस फ़ाइल को Stacki से अलग तरह पढ़ती है, इसलिए हर पंक्ति को सुरक्षित रखने के लिए बदलाव बंद है।',
  'cmsSources.readOnly.label': 'सिर्फ़ पढ़ने के लिए',
  'cmsSources.readOnly.parserFailed': 'इस फ़ाइल को पढ़ा नहीं जा सका: {detail}',
  'cmsSources.readOnly.refused': 'यह कलेक्शन सिर्फ़ पढ़ने के लिए है।',
  'cmsSources.readOnly.webSource': 'ये पंक्तियाँ वेब से आती हैं। इन्हें वहीं बदलें जहाँ ये रखी हैं।',
  'cmsSources.refresh.action': 'रीफ़्रेश करें',
  'cmsSources.refresh.done': 'अप-टू-डेट है।',
  'cmsSources.refresh.failed': 'अपडेट नहीं हो सका। पिछली पंक्तियाँ दिख रही हैं।',
  'cmsSources.refresh.local': 'ये पंक्तियाँ आपकी साइट की फ़ाइलों में हैं।',
  'cmsSources.refresh.never': 'अभी तक लाया नहीं गया',
  'cmsSources.refresh.nothing': 'रीफ़्रेश करने को कुछ नहीं है। ये पंक्तियाँ आपकी साइट की फ़ाइलों में हैं।',
  'cmsSources.refresh.running': 'रीफ़्रेश हो रहा है…',
  'cmsSources.refresh.stale': 'अपडेट नहीं हो सका। {time} का डेटा दिख रहा है।',
  'cmsSources.refresh.updated': '{time} को अपडेट किया गया',
  'cmsSources.skipped': {
    one: '{count} पंक्ति में id या slug नहीं है, या दोहराया गया है, इसलिए आपकी साइट उसे छोड़ देती है।',
    other: '{count} पंक्तियों में id या slug नहीं है, या दोहराए गए हैं, इसलिए आपकी साइट उन्हें छोड़ देती है।',
  },
  'cmsSources.support.astroMissing': 'पहले इस साइट के पैकेज इंस्टॉल करें।',
  'cmsSources.support.needsAstro5': 'Astro 5 या उसके बाद का संस्करण चाहिए।',
} as const satisfies CatalogOf<MessageKey>;
