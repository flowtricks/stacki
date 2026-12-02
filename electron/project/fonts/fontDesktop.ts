// The Fonts service's parts as Desktop runs them: font files read in an Electron utility process, the recovery
// journal and the downloaded catalog in the app's own data folder (never in a project), and online requests
// through the production safeFetch.
import * as path from 'node:path';
import { safeFetch, SAFE_FETCH_LIMITS } from '../../lib/safeFetch/safeFetch';
import type { FontServices } from './fontService';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { fileJournal } from './fontJournal';
import { createOnlineFonts } from './fontOnline';
import { processFontReader } from './fontReader';
import { utilityReaderChild, type Utility } from './fontReaderUtility';

export function desktopFontServices(utility: Utility, userData: string): FontServices {
  const reader = processFontReader({ timeoutMs: FONT_LIMITS.parseMsMax }, () => utilityReaderChild(utility));
  return {
    reader,
    journal: fileJournal(path.join(userData, 'font-journal')),
    online: createOnlineFonts({
      fetch: safeFetch,
      reader,
      cacheFile: path.join(userData, 'font-catalog.json'),
      now: Date.now,
      timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs,
    }),
  };
}
