// The sections of the canvas page that failed to render, told to the app (shared/page/sectionFailure.ts).
//
// The dev server draws a placeholder where a component threw (electron/previewServer/sectionGuard.ts); the page
// itself loads and stays editable. The placeholder has no words of the editor's language, so the app says it in a
// notice with a way to open the file. This tells it which sections failed: on load, after each patch the morph client
// applies (`avb:morphed`), and again whenever the app asks for the rendering (a report sent before its listener mounted
// is lost). A report goes out only when the failures differ from the last one sent, and always when asked; an empty
// one says the page is whole again, which takes the notice down.
import { SECTION_FAILURE_MESSAGE, readSectionFailures, sectionFailuresKey } from '../../shared/page/sectionFailure';

type Post = (message: unknown) => void;

let poster: Post | undefined;
let lastKey: string | undefined;

/** Starts telling the app which sections of this canvas page failed to render. Desktop's preload and Studio's
 * preview client call it in the canvas's own frame only. */
export function reportSectionFailures(post: Post): void {
  poster = post;
  const look = (): void => send({ force: false });
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', look, { once: true });
  } else {
    look();
  }
  document.addEventListener('avb:morphed', look);
}

/** Says the failures again, changed or not: the app asked for the rendering. */
export function resendSectionFailures(): void {
  send({ force: true });
}

function send({ force }: { readonly force: boolean }): void {
  const post = poster;
  if (post === undefined) {
    return;
  }
  const failures = readSectionFailures(document);
  const key = sectionFailuresKey(failures);
  if (!force && key === lastKey) {
    return;
  }
  lastKey = key;
  post({ type: SECTION_FAILURE_MESSAGE, failures });
}
