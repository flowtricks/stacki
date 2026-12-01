// An editor's pending images made ready for its host: each one's bytes (carried by the paste, or a clipboard file's) or
// its https address, with a name to save it under. An image over the bounds is not sent; the editor reports it.
/// <reference lib="dom" />
import { assert } from '../core/assert';
import { PASTE_IMPORT_LIMITS, base64CharsFor, type PasteImportImage, type PasteImportSource } from '../properties/pasteImport';
import type { PendingPasteImage } from '../page/paste/pasteWrite';

export interface PreparedImages {
  readonly images: readonly PasteImportImage[];
  /** The tokens of images that cannot be sent. */
  readonly refused: readonly string[];
}

/** `files` are the clipboard's own, taken off the paste event while it was alive. */
export async function preparePastedImages(pending: readonly PendingPasteImage[], files: readonly File[]): Promise<PreparedImages> {
  assert(pending.length <= PASTE_IMPORT_LIMITS.imagesMax, 'Paste: the images saved are bounded');
  const images: PasteImportImage[] = [];
  const refused: string[] = [];
  let characters = 0;
  for (const { token, image } of pending) {
    const source = await importSource(image.source, files);
    const size = source?.kind === 'bytes' ? source.base64.length : 0;
    if (source === undefined || characters + size > base64CharsFor(PASTE_IMPORT_LIMITS.totalBytesMax)) {
      refused.push(token);
      continue;
    }
    assert(size <= base64CharsFor(PASTE_IMPORT_LIMITS.imageBytesMax), 'Paste: no image sent is over the bound the host parses');
    characters += size;
    images.push({ token, name: suggestedName(image.alt, source), source });
  }
  assert(images.length + refused.length === pending.length, 'Paste: every image is sent or refused');
  assert(characters <= base64CharsFor(PASTE_IMPORT_LIMITS.totalBytesMax), 'Paste: the images sent are within their bound together');
  assert(new Set(images.map((image) => image.token)).size === images.length, 'Paste: a token names one image');
  return { images, refused };
}

async function importSource(source: PendingPasteImage['image']['source'], files: readonly File[]): Promise<PasteImportSource | undefined> {
  const charsMax = base64CharsFor(PASTE_IMPORT_LIMITS.imageBytesMax);
  switch (source.kind) {
    case 'data':
      return source.base64.length > 0 && source.base64.length <= charsMax && /^[A-Za-z0-9+/]+={0,2}$/.test(source.base64)
        ? { kind: 'bytes', base64: source.base64 }
        : undefined;
    case 'file': {
      const file = files[source.index];
      if (file === undefined || file.size === 0 || file.size > PASTE_IMPORT_LIMITS.imageBytesMax) {
        return undefined;
      }
      try {
        return { kind: 'bytes', base64: base64Of(new Uint8Array(await file.arrayBuffer())) };
      } catch {
        // A file the clipboard no longer gives is one image not brought in.
        return undefined;
      }
    }
    case 'remote':
      return source.url.length <= PASTE_IMPORT_LIMITS.urlCharsMax && /^https:\/\//i.test(source.url) ? { kind: 'url', url: source.url } : undefined;
    case 'address':
    case 'refused':
      return undefined;
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32_768));
  }
  const encoded = btoa(binary);
  assert(encoded.length === base64CharsFor(bytes.length), 'Paste: every byte of a file is encoded');
  return encoded;
}

// The alt text, or the address's last part when it reads as a file's name (a hosted document's long keys do not). The
// host makes the file name safe; this only suggests it.
function suggestedName(alt: string, source: PasteImportSource): string {
  if (alt.trim() !== '') {
    return alt.trim().slice(0, PASTE_IMPORT_LIMITS.nameCharsMax);
  }
  if (source.kind !== 'url') {
    return '';
  }
  const last = source.url.split(/[?#]/)[0]?.split('/').pop() ?? '';
  const named = /^([\w%. -]{1,80})\.(?:png|jpe?g|gif|webp|avif)$/i.exec(last)?.[1];
  const name = named ?? '';
  assert(name.length <= PASTE_IMPORT_LIMITS.nameCharsMax, 'Paste: a suggested name is within the bound the host parses');
  return name;
}
