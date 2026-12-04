// The images of a paste typed on the canvas. The frame cannot write files: it sends each image to the editor's host,
// which saves it into the project and answers with the address to write. Until then a placeholder stands in the text.
// An editor that closes first writes its words at once, and writes again with the images when they have arrived.
import { assert } from '../../shared/core/assert';
import { preparePastedImages } from '../../shared/ipc/pasteImagePrepare';
import { PASTE_ATTRIBUTE, PASTE_STATE_ATTRIBUTE, pendingImageElement, settlePendingImage, withoutPendingImages } from '../../shared/page/paste/pendingImages';
import type { RichPasteOutcome } from '../../shared/page/richPaste';
import type { PasteImportImage } from '../../shared/properties/pasteImport';
import { parseRichImageReply } from '../../shared/properties/canvasText';

/**
 * The host's own bounds end a save of one batch well inside this; past it, an image is taken as not brought in. Each
 * image's clock starts when its batch is sent, so a paste of many batches never times out its later ones.
 */
const ANSWER_MS_MAX = 60_000;

/** Marks a placeholder in HTML read while its image is still on the way, to be filled when it arrives. */
export const HELD_IMAGE_ATTRIBUTE = 'data-stacki-pending';

// One entry an image the frame's pastes set aside and the host has not answered: those pastes bound it, and each entry
// leaves when answered or timed out.
const waiting = new Map<string, (address: string | undefined) => void>();
const clocks = new Map<string, ReturnType<typeof setTimeout>>();

/** Takes the host's answer about one image; false for any other message. */
export function receiveRichImage(input: unknown): boolean {
  const reply = parseRichImageReply(input);
  if (reply === undefined) {
    return false;
  }
  waiting.get(reply.token)?.(reply.address);
  return true;
}

export interface FrameImagePaste {
  /** Sends a paste's images on their way. */
  readonly take: (outcome: RichPasteOutcome, files: readonly File[]) => void;
  /** Whether any image is still on its way. */
  readonly pending: () => boolean;
  /** Every image's address by token, once all are answered. */
  readonly settled: () => Promise<ReadonlyMap<string, string | undefined>>;
}

export function createFrameImagePaste(
  container: HTMLElement,
  host: {
    readonly send: (images: readonly PasteImportImage[], dropped: number) => void;
    /** An image arrived in the text being typed. */
    readonly changed: () => void;
  },
): FrameImagePaste {
  const answers = new Map<string, Promise<string | undefined>>();
  let open = 0;
  const expect = (token: string, element: HTMLImageElement | undefined) => {
    assert(!waiting.has(token), 'An image is waited on once');
    open += 1;
    answers.set(
      token,
      new Promise((resolve) => {
        const done = (address: string | undefined) => {
          if (!waiting.delete(token)) {
            return;
          }
          clearTimeout(clocks.get(token));
          clocks.delete(token);
          open -= 1;
          // The element is settled even when an undo has taken it out: a redo brings the same one back.
          if (element !== undefined) {
            settlePendingImage(element, address);
            if (container.contains(element)) {
              host.changed();
            }
          }
          resolve(address);
        };
        waiting.set(token, done);
      }),
    );
  };
  // A batch at a time, the next prepared once the host has answered every image of the one before: a paste of any
  // number of images holds one batch's bytes, and the host is never handed more than one batch of this paste at once.
  const sendInBatches = async (outcome: RichPasteOutcome, files: readonly File[]): Promise<void> => {
    let dropped = outcome.dropped;
    for (let from = 0; from < outcome.pending.length;) {
      const prepared = await preparePastedImages(outcome.pending, files, from);
      assert(prepared.next > from, 'Every batch of images moves on');
      from = prepared.next;
      prepared.refused.forEach((token) => waiting.get(token)?.(undefined));
      for (const { token } of prepared.images) {
        clocks.set(
          token,
          setTimeout(() => waiting.get(token)?.(undefined), ANSWER_MS_MAX),
        );
      }
      host.send(prepared.images, dropped + prepared.refused.length);
      dropped = 0;
      await Promise.all(prepared.images.map(async ({ token }) => answers.get(token)));
    }
    if (dropped > 0) {
      // A paste with no image to send still says what it left out.
      host.send([], dropped);
    }
  };
  return {
    take: (outcome, files) => {
      for (const { token } of outcome.pending) {
        expect(token, pendingImageElement(container, token));
      }
      void sendInBatches(outcome, files);
    },
    pending: () => open > 0,
    settled: async () => new Map(await Promise.all(Array.from(answers, async ([token, answer]) => [token, await answer] as const))),
  };
}

/** A copy of one node of the content with every placeholder still in it marked to be filled later. */
export function holdPendingImages(root: Element): void {
  for (const image of Array.from(root.querySelectorAll(`img[${PASTE_STATE_ATTRIBUTE}="pending"]`))) {
    image.setAttribute(HELD_IMAGE_ATTRIBUTE, image.getAttribute(PASTE_ATTRIBUTE) ?? '');
    image.removeAttribute(PASTE_ATTRIBUTE);
    image.removeAttribute(PASTE_STATE_ATTRIBUTE);
    image.removeAttribute('width');
    image.removeAttribute('height');
  }
}

/** Held HTML with each image at its address; one that could not be brought in goes. */
export function filledImages(html: string, addresses: ReadonlyMap<string, string | undefined>): string {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const root = holder.content.ownerDocument.createElement('div');
  root.append(holder.content);
  for (const image of Array.from(root.querySelectorAll(`img[${HELD_IMAGE_ATTRIBUTE}]`))) {
    const token = image.getAttribute(HELD_IMAGE_ATTRIBUTE) ?? '';
    image.removeAttribute(HELD_IMAGE_ATTRIBUTE);
    image.setAttribute(PASTE_ATTRIBUTE, token);
    image.setAttribute(PASTE_STATE_ATTRIBUTE, 'pending');
    settlePendingImage(image, addresses.get(token));
  }
  withoutPendingImages(root);
  return root.innerHTML;
}
