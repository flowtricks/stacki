import { parsePreviewSnapshotMessage, parsePreviewUnchangedMessage, type PreviewSnapshotMessage } from '../../../shared/properties/previewSnapshot';
import { parseComponentPreviewMessage } from './paletteModel';
import { STILL_PAGE_FRAME } from '../../../shared/properties/canvasScrollbar';
import { RENDER_TIMEOUT_MS, type ProduceOutcome, type Producer, type TileSource } from './previewSnapshotStore';

// Renders a tile by loading the preview route in a frame and waiting for the page to hand back its snapshot. A tile
// on screen gives the frame a place in its card (its live slot): the frame is the card's picture, live, so a hover
// style or a script on the component works as on the page, and it stays there after it answers. A frame for a tile
// with no slot lives off to the side in one container and is removed as soon as it answers. The store starts at most
// its concurrency at a time, so loading costs the editor no more than a few page loads at once.

/**
 * After its page loads, how long a frame may stay silent before it is taken for an error page. Above the page's own
 * bounded waits (its page context, 4 s, then its pictures, 3 s), so a slow but working page is never given up on.
 */
export const SILENT_AFTER_LOAD_MS = 10_000;

/** Where a hidden producing frame sits: in the viewport (so it is painted), unseen and untouchable. */
export const FRAME_CONTAINER_STYLE = 'position:fixed;left:0;top:0;width:1200px;height:800px;opacity:0;pointer-events:none;overflow:hidden;z-index:-1';

export interface FrameProducerOptions {
  /** The page the frames live in, read when a frame is made (a test swaps its page between runs). */
  readonly document: () => Document;
  /** Turns a route address into one the frame may load (Studio's draft sessions); the address itself when absent. */
  readonly resolve?: ((url: string) => Promise<string>) | undefined;
  /** The card element a tile's live frame goes in, while the tile's card is mounted. */
  readonly slot?: ((id: string) => HTMLElement | undefined) | undefined;
  /** A snapshot a live frame sends after its first (its page settled again: a font, a picture, a script). */
  readonly later?: ((id: string, message: PreviewSnapshotMessage) => void) | undefined;
}

export function createFrameProducer({ document: hostDocument, resolve, slot, later }: FrameProducerOptions): Producer {
  let container: HTMLElement | undefined;
  const hold = (): HTMLElement => {
    if (container === undefined || !container.isConnected) {
      container = hostDocument().createElement('div');
      container.setAttribute('aria-hidden', 'true');
      // Inside the viewport, invisible and under everything: Chromium gives a cross-origin frame that lies outside the
      // viewport no animation frames, so a frame parked off screen never settled and every tile timed out.
      container.style.cssText = FRAME_CONTAINER_STYLE;
      hostDocument().body.appendChild(container);
    }
    return container;
  };
  return async (source: TileSource, knownKey: string | undefined): Promise<ProduceOutcome> => {
    const place = slot?.(source.id);
    // A live frame always draws: a page that only confirms its key draws nothing a person could look at.
    const withKnown = knownKey === undefined || place !== undefined ? source.url : `${source.url}&known=${knownKey}`;
    let url: string;
    try {
      url = resolve === undefined ? withKnown : await resolve(withKnown);
    } catch {
      return { kind: 'unresolved' };
    }
    return await new Promise<ProduceOutcome>((done) => {
      const frame = hostDocument().createElement('iframe');
      // eslint-disable-next-line stacki/no-native-title -- names an iframe, never shown on hover
      frame.title = `${source.name} preview`;
      frame.tabIndex = -1;
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      // The component is measured at the frame's whole width.
      frame.setAttribute('scrolling', STILL_PAGE_FRAME.scrolling);
      frame.className = 'insert-live-frame';
      frame.style.cssText = place === undefined ? 'width:1200px;height:800px;border:0' : 'width:1200px;height:100%;border:0';
      let silence: ReturnType<typeof setTimeout> | undefined;
      let sawReady = false;
      let answered = false;
      const stop = (): void => {
        clearTimeout(overall);
        clearTimeout(silence);
      };
      const finish = (outcome: ProduceOutcome): void => {
        stop();
        answered = true;
        const stays = outcome.kind === 'snapshot' && place !== undefined && frame.isConnected;
        if (stays) {
          // The card shows its frame from this answer on, never before: a frame still loading is blank.
          frame.dataset['answered'] = 'true';
        } else {
          window.removeEventListener('message', receive);
          frame.remove();
        }
        done(outcome);
      };
      const receive = (event: MessageEvent<unknown>): void => {
        if (!frame.isConnected) {
          // The card went (the palette closed): its frame went with it, and so does this listener.
          window.removeEventListener('message', receive);
          return;
        }
        if (event.source !== frame.contentWindow) {
          return;
        }
        const snapshot = parsePreviewSnapshotMessage(event.data);
        if (snapshot !== undefined) {
          if (answered) {
            later?.(source.id, snapshot);
          } else {
            finish({ kind: 'snapshot', message: snapshot });
          }
          return;
        }
        if (answered) {
          return;
        }
        const unchanged = parsePreviewUnchangedMessage(event.data);
        if (unchanged !== undefined) {
          finish({ kind: 'unchanged', key: unchanged.key });
          return;
        }
        const status = parseComponentPreviewMessage(event.data);
        if (status?.status === 'empty') {
          finish({ kind: 'empty', reason: status.reason ?? 'The component rendered nothing.' });
        } else if (status?.status === 'ready') {
          sawReady = true;
        }
      };
      // A live frame whose card went (the palette closed) before it answered is abandoned, not failed: the tile is
      // asked again the next time its card is on screen.
      const gone = (): boolean => place !== undefined && !frame.isConnected;
      const overall = setTimeout(() => finish(gone() ? { kind: 'abandoned' } : { kind: 'timeout' }), RENDER_TIMEOUT_MS);
      window.addEventListener('message', receive);
      frame.addEventListener('load', () => {
        if (answered) {
          return;
        }
        silence = setTimeout(() => {
          // A page that is ready but never sends its snapshot is as stuck as one that never answered.
          finish(
            gone()
              ? { kind: 'abandoned' }
              : sawReady
                ? { kind: 'timeout' }
                : { kind: 'empty', reason: 'Threw: The preview page loaded but did not render the component. Open it on a page to see the error.' },
          );
        }, SILENT_AFTER_LOAD_MS);
      });
      frame.src = url;
      if (place === undefined) {
        hold().appendChild(frame);
      } else {
        // One live frame per card: a retry's frame takes the place of the one before.
        for (const previous of Array.from(place.querySelectorAll('iframe'))) {
          previous.remove();
        }
        place.appendChild(frame);
      }
    });
  };
}
