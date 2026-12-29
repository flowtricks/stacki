// The white a browser window has behind a page with no background, put behind that page only
// (shared/properties/pageBackdrop.ts). The mark goes on the frame's own element, beside React's attributes: while a page
// is replaced two frames are drawn, and each keeps its own answer. styles.css `.frame-clip iframe` paints it.
import { useEffect, type RefObject } from 'react';
import { parsePageBackdropMessage } from '../../../shared/properties/pageBackdrop';

export function usePageBackdrop(holderRef: RefObject<HTMLElement>): void {
  useEffect(() => {
    const holder = holderRef.current;
    if (holder === null) {
      return undefined;
    }
    const heard = (event: MessageEvent<unknown>): void => {
      const message = parsePageBackdropMessage(event.data);
      if (message === undefined) {
        return;
      }
      const frame = [...holder.querySelectorAll('iframe')].find((candidate) => candidate.contentWindow === event.source);
      if (frame === undefined) {
        return;
      }
      if (message.covered === 'unknown') {
        // Marked, so `loaded` below leaves the frame to its page. A page that replaces another in the same frame keeps
        // the other's backdrop until it knows its own.
        frame.dataset['pageBackdrop'] ??= 'unknown';
      } else {
        frame.dataset['pageBackdrop'] = message.covered ? 'covered' : 'white';
      }
    };
    // A document with no Stacki client in it (a plain file Studio's site serves) never says: loaded, it is a page like
    // any other. `load` does not bubble, so it is captured.
    const loaded = (event: Event): void => {
      const frame = event.target;
      if (frame instanceof HTMLIFrameElement) {
        frame.dataset['pageBackdrop'] ??= 'white';
      }
    };
    window.addEventListener('message', heard);
    holder.addEventListener('load', loaded, true);
    return () => {
      window.removeEventListener('message', heard);
      holder.removeEventListener('load', loaded, true);
    };
  }, [holderRef]);
}
