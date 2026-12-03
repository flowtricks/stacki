// Hindi `recovery` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/recovery';

export const messages = {
  'recovery.pane.canvas': 'कैनवास',
  'recovery.pane.codeView': 'कोड व्यू',
  'recovery.pane.leftPanel': 'यह पैनल',
  'recovery.pane.rightPanel': 'यह पैनल',
  'recovery.reason.loadFailed': 'ऐप विंडो लोड नहीं हो सकी ({description}, कोड {code})।',
  'recovery.reason.loopGuard': 'इसे {count} बार रीलोड किया गया और यह हर बार विफल रही, इसलिए Stacki ने कोशिश बंद कर दी।',
  'recovery.reason.renderError': 'इंटरफ़ेस बनाते समय क्रैश हो गया: {message}',
  'recovery.reason.rendererGone': 'ऐप विंडो अचानक रुक गई ({reason})।',
  'recovery.screen.copied': 'कॉपी हो गया',
  'recovery.screen.copyDetails': 'विवरण कॉपी करें',
  'recovery.screen.filesSafe': 'डिस्क पर आपकी प्रोजेक्ट फ़ाइलें नहीं बदली गईं।',
  'recovery.screen.openProject': 'दूसरा प्रोजेक्ट खोलें',
  'recovery.screen.reload': 'रीलोड करें',
  'recovery.screen.title': 'Stacki को ठीक होना होगा',
} as const satisfies CatalogOf<MessageKey>;
