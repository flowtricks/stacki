// What a frame shows behind a page that does not cover its own canvas, and the message that says so.
//
// A browser window is white behind a page that sets no background. An iframe is not: its document is transparent there,
// so whatever the app draws behind the frame shows through for the page's whole life. The app cannot simply draw white:
// it shows wherever the page has not painted yet (a load, the new edge of a fast resize), and flashes on a dark page.
// Only the page knows which it is, so its frame says:
//   frame → app  `avb:page-backdrop` { covered }  true when the page paints its whole canvas itself, false when it does
//                not, 'unknown' as its first word: it will say, so the app must not take a loaded frame for a silent page.
//
// Why not `color-scheme` on the frame element, which makes the browser paint an opaque canvas by itself: it also decides
// `prefers-color-scheme` inside the page, so the person's site would switch theme.

import { assert } from '../core/assert';

export const PAGE_BACKDROP_MESSAGE = 'avb:page-backdrop';

export interface PageBackdropMessage {
  readonly type: typeof PAGE_BACKDROP_MESSAGE;
  /** The page paints its whole canvas: a background of its own, or the browser's dark canvas (`color-scheme: dark`). */
  readonly covered: PageCovered;
}

/** `unknown` until the page is parsed and its style sheets are in. */
export type PageCovered = boolean | 'unknown';

export function pageBackdropMessage(page: Pick<PageBackdropMessage, 'covered'>): PageBackdropMessage {
  const message = { type: PAGE_BACKDROP_MESSAGE, covered: page.covered } as const;
  assert(parsePageBackdropMessage(message) !== undefined, 'pageBackdropMessage: the message parses');
  return message;
}

export function parsePageBackdropMessage(input: unknown): PageBackdropMessage | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  if (Reflect.get(input, 'type') !== PAGE_BACKDROP_MESSAGE) {
    return undefined;
  }
  const covered: unknown = Reflect.get(input, 'covered');
  if (typeof covered === 'boolean' || covered === 'unknown') {
    return { type: PAGE_BACKDROP_MESSAGE, covered };
  }
  return undefined;
}
