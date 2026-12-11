// What makes a sampled value an image: the object Astro hands over for an imported image, and a text that
// is a path to an image file. The data tree, the picker's rows and the chips all read these two, so a row
// is drawn as an image wherever it is drawn.
//
// Both tests are deliberately narrow, because a wrong "image" mark on an ordinary text field is worse than a
// missing one: an object is ImageMetadata only with all four of its members, each of the right type, and a
// text is an image path only when it is one address (no spaces) that starts like a path or an address and
// ends in an image extension. Prose that merely mentions "logo.png" has spaces and never qualifies.

import { PLATFORM_LIMITS } from '../../shared/core/limits';
import { toRecord } from '../../shared/core/record';

/** Extensions an image path may end in. */
export const IMAGE_PATH_EXTENSIONS = ['avif', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp'] as const;

// A path or web address with no whitespace, an image extension, and an optional query or fragment.
const IMAGE_PATH = /^(?:https?:\/\/|\/|\.{1,2}\/)\S*\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]\S*)?$/i;

/** Most characters of text read as a path: an address longer than this is data, not a file name. */
export const IMAGE_PATH_CHARS_MAX = PLATFORM_LIMITS.stringUnitsMax;

/** The members Astro's ImageMetadata always has. */
export const IMAGE_METADATA_MEMBERS = ['src', 'width', 'height', 'format'] as const;

/** True when `text` is one path or address that names an image file. */
export function isImagePathText(text: string): boolean {
  if (text.length > IMAGE_PATH_CHARS_MAX) {
    return false;
  }
  return IMAGE_PATH.test(text);
}

/** True when `value` is the object Astro describes an imported image with: `src`, `width`, `height` and `format`. */
export function isImageMetadata(value: unknown): boolean {
  const record = toRecord(value);
  if (record === undefined) {
    return false;
  }
  if (typeof record['src'] !== 'string') {
    return false;
  }
  if (typeof record['width'] !== 'number') {
    return false;
  }
  if (typeof record['height'] !== 'number') {
    return false;
  }
  return typeof record['format'] === 'string';
}
