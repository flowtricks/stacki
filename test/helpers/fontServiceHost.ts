// A Fonts service for tests: files read in this process (fontReader.ts's in-process reader, for speed), no
// recovery journal unless one is asked for, and an online catalog that is unreachable unless a test gives one.
// The reading process, the journal and the online catalog each have their own suites.
import { err } from '#dist/shared/core/result.js';
import { NO_JOURNAL, type FontJournal } from '#dist/electron/project/fonts/fontJournal.js';
import type { OnlineFonts } from '#dist/electron/project/fonts/fontOnline.js';
import { inProcessFontReader, type FontReader } from '#dist/electron/project/fonts/fontReader.js';
import { FontService } from '#dist/electron/project/fonts/fontService.js';
import type { FontFilePort } from '#dist/electron/project/fonts/fontStore.js';

export const OFFLINE: OnlineFonts = {
  catalog: () => Promise.resolve(err({ code: 'online-unreachable' })),
  preview: () => Promise.resolve(err({ code: 'online-unreachable' })),
  variableAxes: () => Promise.resolve(err({ code: 'online-unreachable' })),
};

export function testFontService(options: {
  readonly port: (root: string) => FontFilePort;
  readonly journal?: FontJournal;
  readonly online?: OnlineFonts;
  readonly reader?: FontReader;
}): FontService {
  return new FontService({
    port: options.port,
    reader: options.reader ?? inProcessFontReader,
    journal: options.journal ?? NO_JOURNAL,
    online: options.online ?? OFFLINE,
  });
}
