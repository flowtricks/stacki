/*
 * The canvas height a person chose, remembered across restarts and projects.
 *
 * Why not per project, and not in `.stacki/`: the height makes up for the person's own monitor (on a tall one a
 * canvas that fills the window makes 100vh far taller than any visitor's screen), so it is the same in every
 * project and no business of a teammate's. Best-effort, as the other stored preferences are: storage that throws or
 * holds something malformed means no choice, and the canvas fills the window.
 */
import { parsePreviewHeight } from './previewViewport';

const STORAGE_KEY = 'stacki.preview.canvasHeight';

export function readCanvasHeight(): number | undefined {
  try {
    return parsePreviewHeight(localStorage.getItem(STORAGE_KEY) ?? '');
  } catch {
    return undefined;
  }
}

export function storeCanvasHeight(heightPx: number | undefined): void {
  try {
    if (heightPx === undefined) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, String(Math.round(heightPx)));
    }
  } catch {
    /* noop: an unsaved height lasts until the window closes */
  }
}
