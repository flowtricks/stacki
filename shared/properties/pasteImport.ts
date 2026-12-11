// The images of a paste on their way into the project. The editors hand each one over as its bytes or its https address,
// and the host (Desktop's main process, Studio's server) checks what it really is, saves it among the project's assets
// and answers with where it went. Nothing in a request names a file of this computer.
import { assert } from '../core/assert';
import { list, record } from '../core/boundary';
import { PLATFORM_LIMITS } from '../core/limits';

export const PASTE_IMPORT_LIMITS = {
  /** The images of one message to the host: a larger paste is sent in batches (shared/ipc/pasteImagePrepare.ts). */
  imagesMax: 30,
  /** One image's bytes: what Studio's own upload takes. */
  imageBytesMax: 20_000_000,
  /** The bytes of every image of one paste together, carried or fetched. */
  totalBytesMax: 60_000_000,
  /** The longest name an image suggests for its file. */
  nameCharsMax: 200,
  /** The longest address fetched. */
  urlCharsMax: 4_096,
  tokenCharsMax: 80,
  /** How many numbered names are tried for a taken one: past every file a folder can list, so a name is always found. */
  namesTriedMax: PLATFORM_LIMITS.arrayLengthMax,
  stemCharsMax: 60,
} as const satisfies Record<string, number>;

/** The base64 characters `bytes` bytes take. */
export function base64CharsFor(bytes: number): number {
  assert(Number.isSafeInteger(bytes), 'Pasted images: a size is a whole number of bytes');
  assert(bytes >= 0, 'Pasted images: a size is never negative');
  return Math.ceil(bytes / 3) * 4;
}

/**
 * Where a surface's images go. `optimized`: under src/, which Astro's build reads (a Markdown body's relative path, or
 * an import in a page). `served`: under public/, for HTML kept as text, where only an address the site serves as it is
 * still works once built.
 */
export const PASTE_IMAGE_USES = ['optimized', 'served'] as const;
export type PasteImageUse = (typeof PASTE_IMAGE_USES)[number];

export type PasteImportSource = { readonly kind: 'bytes'; readonly base64: string } | { readonly kind: 'url'; readonly url: string };

export interface PasteImportImage {
  /** Names the image in the answer. */
  readonly token: string;
  /** What the file may be named after: the alt text, or the address's last part. */
  readonly name: string;
  readonly source: PasteImportSource;
}

export interface PasteImportRequest {
  readonly use: PasteImageUse;
  readonly images: readonly PasteImportImage[];
}

export interface PasteImportResult {
  readonly token: string;
  /** The file's project path (`src/assets/a.png`); undefined when the image could not be brought in. */
  readonly path: string | undefined;
}

function boundedText(input: unknown, charsMax: number, name: string): string {
  if (typeof input !== 'string') {
    throw new Error(`Pasted image ${name}: expected a string`);
  }
  if (input.length > charsMax) {
    throw new Error(`Pasted image ${name}: exceeds limit`);
  }
  return input;
}

export function parsePasteToken(input: unknown): string {
  const token = boundedText(input, PASTE_IMPORT_LIMITS.tokenCharsMax, 'token');
  if (!/^[a-z0-9-]+$/i.test(token)) {
    throw new Error('Pasted image token: expected letters, digits and dashes');
  }
  return token;
}

function parseSource(input: unknown): PasteImportSource {
  const value = record(input);
  if (value['kind'] === 'bytes') {
    const base64 = boundedText(value['base64'], base64CharsFor(PASTE_IMPORT_LIMITS.imageBytesMax), 'bytes');
    if (base64.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      throw new Error('Pasted image bytes: expected base64');
    }
    return { kind: 'bytes', base64 };
  }
  if (value['kind'] === 'url') {
    const url = boundedText(value['url'], PASTE_IMPORT_LIMITS.urlCharsMax, 'address');
    if (!/^https:\/\//i.test(url)) {
      throw new Error('Pasted image address: expected https');
    }
    return { kind: 'url', url };
  }
  throw new Error('Pasted image source: unknown kind');
}

export function parsePasteImportImages(input: unknown): readonly PasteImportImage[] {
  const entries = list((entry) => entry)(input);
  if (entries.length === 0 || entries.length > PASTE_IMPORT_LIMITS.imagesMax) {
    throw new Error('Pasted images: expected between one and the most a paste holds');
  }
  let characters = 0;
  const images = entries.map((entry): PasteImportImage => {
    const value = record(entry);
    const source = parseSource(value['source']);
    characters += source.kind === 'bytes' ? source.base64.length : 0;
    return { token: parsePasteToken(value['token']), name: boundedText(value['name'], PASTE_IMPORT_LIMITS.nameCharsMax, 'name'), source };
  });
  if (characters > base64CharsFor(PASTE_IMPORT_LIMITS.totalBytesMax)) {
    throw new Error('Pasted images: exceed the limit together');
  }
  if (new Set(images.map((image) => image.token)).size !== images.length) {
    throw new Error('Pasted images: a token names one image');
  }
  return images;
}

export function parsePasteImageUse(input: unknown): PasteImageUse {
  const use = PASTE_IMAGE_USES.find((candidate) => candidate === input);
  if (use === undefined) {
    throw new Error('Pasted images: unknown use');
  }
  return use;
}

export function parsePasteImportRequest(input: unknown): PasteImportRequest {
  const value = record(input);
  return { use: parsePasteImageUse(value['use']), images: parsePasteImportImages(value['images']) };
}

export function parsePasteImportResults(input: unknown): readonly PasteImportResult[] {
  const results = list((entry) => entry)(record(input)['results']);
  if (results.length > PASTE_IMPORT_LIMITS.imagesMax) {
    throw new Error('Pasted images: more answers than a paste holds');
  }
  return results.map((entry): PasteImportResult => {
    const value = record(entry);
    const path = value['path'];
    if (path === undefined) {
      return { token: parsePasteToken(value['token']), path: undefined };
    }
    const text = boundedText(path, PASTE_IMPORT_LIMITS.urlCharsMax, 'path');
    if (!/^(?:src|public)\//.test(text) || text.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
      throw new Error('Pasted image path: expected a path under src/ or public/');
    }
    return { token: parsePasteToken(value['token']), path: text };
  });
}

const FILE_STEM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;

/** A file name's stem from what an image suggests: plain letters, digits and dashes, on every system. */
export function pasteImageStem(suggestion: string): string {
  const stem = suggestion
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.(?:png|jpe?g|gif|webp|avif|svg)$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, PASTE_IMPORT_LIMITS.stemCharsMax)
    .replace(/-+$/, '');
  const named = stem === '' ? 'pasted-image' : stem;
  const safe = WINDOWS_DEVICE.test(named) ? `image-${named}` : named;
  // The name goes into a path: whatever was suggested, nothing but this shape may come out.
  assert(FILE_STEM.test(safe), 'Pasted images: a file stem is plain letters, digits and single dashes');
  assert(!WINDOWS_DEVICE.test(safe), 'Pasted images: a file stem is no device name');
  return safe;
}

/** The names tried for a file, in order: `photo.png`, `photo-1.png`, and on. */
export function* pasteImageNames(stem: string, extension: string): Generator<string> {
  assert(FILE_STEM.test(stem), 'Pasted images: names are made from a safe stem');
  assert(/^[a-z]{3,4}$/.test(extension), 'Pasted images: an extension is a raster kind');
  yield `${stem}.${extension}`;
  for (let number = 1; number < PASTE_IMPORT_LIMITS.namesTriedMax; number += 1) {
    yield `${stem}-${number}.${extension}`;
  }
}
