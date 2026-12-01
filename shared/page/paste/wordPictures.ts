// The pictures of a Word document's clipboard. Word on the desktop puts HTML on the clipboard whose `<img>`s name files
// in a temporary folder of this computer (`file:///…/clip_image001.png`). Those files are never read: a paste that
// could name any path could copy a private file into a public site. The same pictures are also in the clipboard's RTF,
// as hexadecimal inside `\pict` groups, in the order the document shows them, and they are read from there.
//
// The scan is one pass over the text with its own stack of groups: no recursion, no backtracking.
import { assert } from '../../core/assert';
import { PASTE_LIMITS } from './pasteModel';

/** One picture the document shows, in order: its bytes in base64, or undefined for a format that is not brought in. */
export type WordPicture = string | undefined;

const SCAN_LIMITS = { depthMax: 256, picturesMax: 200 } as const;

interface Group {
  readonly picture: Picture | undefined;
  /** Inside `\nonshppict`, the old-format copy of a picture shown beside it, or a list bullet's picture. */
  readonly skipped: boolean;
}

class Picture {
  readonly hex: string[] = [];
  private type: 'raster' | 'other' = 'other';

  mark(type: 'raster' | 'other'): void {
    this.type = type;
  }

  base64(): WordPicture {
    return this.type === 'raster' ? base64OfHex(this.hex.join('')) : undefined;
  }
}

const SKIPPED_DESTINATIONS: ReadonlySet<string> = new Set(['nonshppict', 'listpicture', 'header', 'headerl', 'headerr', 'footer', 'footerl', 'footerr']);

export function wordPictures(rtf: string): readonly WordPicture[] {
  if (rtf.length > PASTE_LIMITS.rtfCharsMax || !rtf.startsWith('{\\rtf')) {
    return [];
  }
  const pictures: WordPicture[] = [];
  const stack: Group[] = [];
  // Runs of what each step reads: a brace, a control word with its number, an escaped character, or plain text.
  const token = /[{}]|\\([a-z]+)(-?\d+)? ?|\\'[0-9a-fA-F]{2}|\\[^a-z]|[^{}\\]+/gy;
  while (token.lastIndex < rtf.length && pictures.length < SCAN_LIMITS.picturesMax) {
    const from = token.lastIndex;
    const match = token.exec(rtf);
    if (match === null) {
      break;
    }
    assert(token.lastIndex > from, 'The scan always moves forward, which is what ends it');
    const [read, word, parameter] = match;
    const top = stack.at(-1);
    if (read === '{') {
      if (stack.length >= SCAN_LIMITS.depthMax) {
        return [];
      }
      stack.push({ picture: undefined, skipped: top?.skipped === true });
    } else if (read === '}') {
      stack.pop();
      if (top?.picture !== undefined && !top.skipped) {
        pictures.push(top.picture.base64());
      }
    } else if (word !== undefined) {
      if (word === 'bin') {
        // Raw bytes follow: stepped over, and the picture they belong to is not brought in.
        token.lastIndex += Math.max(0, Number(parameter ?? 0));
        top?.picture?.mark('other');
      } else if (top !== undefined) {
        const next = controlWord(top, word);
        if (next !== top) {
          stack.splice(-1, 1, next);
        }
      }
    } else if (top?.picture !== undefined && !read.startsWith('\\')) {
      top.picture.hex.push(read);
    }
  }
  assert(pictures.length <= SCAN_LIMITS.picturesMax, 'A document yields a bounded number of pictures');
  return pictures;
}

// The group as a word in it leaves it. A picture's hexadecimal is the text of its own group; the groups inside it (its
// properties, its id) keep their text to themselves.
function controlWord(group: Group, word: string): Group {
  let next = group;
  if (word === 'pict' && group.picture === undefined) {
    next = { picture: new Picture(), skipped: group.skipped };
  } else if (SKIPPED_DESTINATIONS.has(word)) {
    next = { picture: undefined, skipped: true };
  } else if (word === 'pngblip' || word === 'jpegblip') {
    group.picture?.mark('raster');
  }
  // A copy counted twice would shift every picture after it onto the wrong image.
  assert(next.skipped || !group.skipped, 'Nothing inside a skipped group is counted again');
  return next;
}

function base64OfHex(text: string): string | undefined {
  const hex = text.replace(/\s+/g, '');
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return undefined;
  }
  const parts: string[] = [];
  // Built in slices whose length is a multiple of three bytes, so each encodes on its own.
  const sliceHex = 3 * 2 * 4_096;
  for (let start = 0; start < hex.length; start += sliceHex) {
    let bytes = '';
    for (let at = start; at < Math.min(start + sliceHex, hex.length); at += 2) {
      bytes += String.fromCharCode(Number.parseInt(hex.slice(at, at + 2), 16));
    }
    parts.push(btoa(bytes));
  }
  const encoded = parts.join('');
  // Only the last slice may pad: padding anywhere else would corrupt the picture.
  assert(encoded.length === Math.ceil(hex.length / 2 / 3) * 4, 'The slices join into one base64 text');
  return encoded;
}
