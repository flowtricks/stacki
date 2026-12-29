import { request } from '../project/projectClient';
import { record, sourcePath, string } from '../../shared/validation';
import { readStyleResource } from './styleReads';

const baselines = new Map<string, string>();
const queues = new Map<string, Promise<unknown>>();

// How long style writes must rest before the rest of Studio hears that a source
// changed. A drag writes many times a second; every listener (canvas text, CMS
// panels, component counts, publish status) re-reading per tick only adds lag,
// and none of them reads stylesheets. The canvas follows each write on its own.
const SOURCE_UPDATED_QUIET_MS = 250;
let sourceUpdatedTimer: ReturnType<typeof setTimeout> | undefined;
function announceSourceUpdated() {
  // The window that saw the write hears about it, even if the page has moved on.
  const target = window;
  clearTimeout(sourceUpdatedTimer);
  sourceUpdatedTimer = setTimeout(() => {
    sourceUpdatedTimer = undefined;
    target.dispatchEvent(new Event('studio:source-updated'));
  }, SOURCE_UPDATED_QUIET_MS);
}
/** The window event for a style file that came, went or was renamed (useAstroFileNotifications.ts sends it). */
export const STYLE_FILES_CHANGED = 'studio:style-files-changed';
export function onStyleFilesChanged(callback: () => void) {
  window.addEventListener(STYLE_FILES_CHANGED, callback);
  return () => window.removeEventListener(STYLE_FILES_CHANGED, callback);
}
export const styleTransport = {
  listStyleFiles: (_project: unknown) => readStyleResource('/studio/api/styles'),
  listAstroStyleFiles: (_project: unknown) => readStyleResource('/studio/api/styles?astro=1'),
  async readStyleFile(input: unknown) {
    const file = sourcePath(input);
    const data = record(await readStyleResource('/studio/api/file?file=' + encodeURIComponent(file)));
    const source = string(data['source']);
    baselines.set(file, source);
    return { css: source };
  },
  writeStyleFile(input: unknown) {
    const data = record(input);
    const file = sourcePath(data['filePath']);
    const source = string(data['css']);
    // Bind the write to the document that produced it. A background variable or
    // font scan can read a newer version while an older style edit is pending.
    const expected = data['base'] === undefined ? undefined : string(data['base']);
    const prior = queues.get(file) ?? Promise.resolve();
    const write = prior.then(async () => {
      const base = expected ?? baselines.get(file);
      if (base === undefined) {
        throw new Error('Read the stylesheet before editing it');
      }
      const result = await request('/studio/api/source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file, source, base }),
      });
      baselines.set(file, source);
      announceSourceUpdated();
      return result;
    });
    queues.set(file, write);
    void write
      .finally(() => {
        if (queues.get(file) === write) {
          queues.delete(file);
        }
      })
      .catch(() => {});
    return write;
  },
};
