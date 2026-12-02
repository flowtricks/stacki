// The placeholders of pasted images in a live editor. A paste's words appear at once; each image stands as a skeleton
// until the editor's host has saved it into the project. The element stays the same one throughout, so undo and redo
// carry it with the paste, and nothing the editor writes ever holds a placeholder: an image still being saved, or one
// that could not be, is left out of what is written.
/// <reference lib="dom" />
import { assert } from '../../core/assert';
import { PASTE_LIMITS, type PasteImage } from './pasteModel';

/** Names the placeholder; kept on the element for as long as the editor lives, never written. */
export const PASTE_ATTRIBUTE = 'data-avb-paste';
export const PASTE_STATE_ATTRIBUTE = 'data-avb-paste-state';

export function pendingImageHTML(token: string, image: Pick<PasteImage, 'width' | 'height'>, escapedAlt: string): string {
  assert(/^[a-z0-9-]{1,80}$/i.test(token), 'Paste: a placeholder is named by a plain token');
  assert(!/["<>]/.test(escapedAlt), 'Paste: alt text arrives escaped');
  // The size the source gave holds the image's room, so the words do not move when it arrives.
  const size = image.width > 0 && image.height > 0 ? ` width="${image.width}" height="${image.height}"` : '';
  return `<img alt="${escapedAlt}" ${PASTE_ATTRIBUTE}="${token}" ${PASTE_STATE_ATTRIBUTE}="pending"${size}>`;
}

export function pendingImageElement(host: Element, token: string): HTMLImageElement | undefined {
  assert(/^[a-z0-9-]{1,80}$/i.test(token), 'Paste: a token is a plain name');
  const found = host.querySelector(`img[${PASTE_ATTRIBUTE}="${token}"]`);
  return found instanceof HTMLImageElement ? found : undefined;
}

/**
 * The file is in the project at `address`, or it could not be brought in. `show` puts the address on the element, for
 * an editor whose own page cannot load it as written.
 */
export function settlePendingImage(element: Element, address: string | undefined, show?: (element: Element, address: string) => void): void {
  assert(element.hasAttribute(PASTE_ATTRIBUTE), 'Paste: only a placeholder is settled');
  assert(element.getAttribute(PASTE_STATE_ATTRIBUTE) === 'pending', 'Paste: a placeholder is settled once');
  element.removeAttribute('width');
  element.removeAttribute('height');
  if (address === undefined) {
    element.setAttribute(PASTE_STATE_ATTRIBUTE, 'failed');
  } else {
    if (show === undefined) {
      element.setAttribute('src', address);
    } else {
      show(element, address);
    }
    element.setAttribute(PASTE_STATE_ATTRIBUTE, 'done');
  }
}

/**
 * HTML as the history of placed blocks compares it: a placeholder is the same one whether its image has arrived or not,
 * so an image arriving never stands between the paste and its undo.
 */
export function withStableImages(html: string): string {
  if (!html.includes(PASTE_ATTRIBUTE)) {
    return html;
  }
  return html.replace(/<img\b(?:[^<>"]|"[^"]*")*>/g, (tag) => {
    const token = /\sdata-avb-paste="([^"]*)"/.exec(tag)?.[1];
    return token === undefined ? tag : `<img ${PASTE_ATTRIBUTE}="${token}">`;
  });
}

/**
 * Takes placeholders out of a copy of the content about to be written: one with its image keeps it and loses its marks;
 * any other goes, with the paragraph or list item that held nothing else.
 */
export function withoutPendingImages(root: Element): void {
  const images = Array.from(root.querySelectorAll(`img[${PASTE_ATTRIBUTE}]`));
  assert(images.length <= PASTE_LIMITS.nodesMax, 'Paste: placeholders are bounded');
  for (const image of images) {
    if (image.getAttribute(PASTE_STATE_ATTRIBUTE) === 'done') {
      image.removeAttribute(PASTE_ATTRIBUTE);
      image.removeAttribute(PASTE_STATE_ATTRIBUTE);
      continue;
    }
    let parent: Element | undefined = image.parentElement ?? undefined;
    image.remove();
    for (let depth = 0; parent !== undefined && parent !== root && depth < PASTE_LIMITS.depthMax; depth += 1) {
      const holds = parent.textContent?.trim() !== '' || parent.querySelector('img, video, hr, table') !== null;
      if (holds || !/^(?:P|A|LI|UL|OL|FIGURE|STRONG|EM|SPAN)$/.test(parent.tagName)) {
        break;
      }
      const above: Element | undefined = parent.parentElement ?? undefined;
      parent.remove();
      parent = above;
    }
  }
  assert(root.querySelectorAll(`img[${PASTE_ATTRIBUTE}]`).length === 0, 'Paste: nothing written holds a placeholder');
}
