// Project images in a Markdown body: the address a chosen file is written as, and
// how an address is shown inside the editor.
//
// Astro processes a body's `![alt](path)` relative to the entry's own file and
// serves a rooted path out of public/ as it is, so a file under src/ is written
// relative to the entry and one under public/ as a rooted URL (assetPath.ts).
//
// The editor's page is not the site, so an address cannot be loaded as written.
// While shown, an image carries a loadable URL in `src` and the written address
// in `data-stacki-src`; both are taken off again before anything is read from
// the editor (`restoredImagesHTML`). All rewriting happens in inert templates,
// where a half-rewritten address is never fetched.
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import type { WireAssetEntry } from '../../shared/ipc/ipcResults';
import { assetRelCandidates, assetValueFor, isExternalAsset } from './assetPath';

export const RICH_IMAGE_LIMITS = {
  /** The longest alt text the editor writes. */
  altCharsMax: 1_000,
  /** The longest address written into a body, a hosted URL's query included. */
  addressCharsMax: 2_048,
  /** The deepest project path an address may name. */
  segmentsMax: 32,
} as const;

/** What Astro's image pipeline and a browser both read. */
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?)$/i;

const SHOWN_SOURCE = 'data-stacki-src';
const SHOWN_STATE = 'data-stacki-image';

/** Why a chosen file or URL cannot be written as an image. */
export type ImageRefusal = 'outside' | 'type' | 'address';

function hasControlCharacter(text: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(text);
}

/** The address a picked project file (`src/assets/a.png`) is written as in the entry stored in `folder`. */
export function markdownImageAddress(rel: string, folder: string): Result<string, ImageRefusal> {
  assert(folder !== '', 'An image address is written for an entry that has a folder');
  if (rel.length > RICH_IMAGE_LIMITS.addressCharsMax || hasControlCharacter(rel) || rel.includes('\\')) {
    return err('address');
  }
  const segments = rel.split('/');
  const rooted = segments[0] === 'public' || segments[0] === 'src';
  const climbs = segments.some((segment) => segment === '' || segment === '.' || segment === '..');
  if (!rooted || climbs || segments.length < 2 || segments.length > RICH_IMAGE_LIMITS.segmentsMax) {
    return err('outside');
  }
  if (!IMAGE_FILE.test(rel)) {
    return err('type');
  }
  // `#` and `?` start a URL's fragment and query, so a file named with one cannot be addressed.
  if (/[#?<>]/.test(rel)) {
    return err('address');
  }
  const address = assetValueFor(rel, folder);
  assert(!address.startsWith('src/'), 'A source file is written relative to the entry');
  return address.length > RICH_IMAGE_LIMITS.addressCharsMax ? err('address') : ok(address);
}

/** A hosted image's public URL, as it is written. */
export function markdownImageURL(url: string): Result<string, ImageRefusal> {
  const text = url.trim();
  if (text.length > RICH_IMAGE_LIMITS.addressCharsMax || hasControlCharacter(text)) {
    return err('address');
  }
  return /^https?:\/\/[^\s<>"]+$/i.test(text) ? ok(text) : err('address');
}

/** Alt text as one bounded line: a line break would end the paragraph the image is in. */
export function imageAltText(input: string): string {
  const text = input.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, RICH_IMAGE_LIMITS.altCharsMax);
  assert(!text.includes('\n'), 'Alt text is one line');
  return text;
}

/** How the editor shows an address. */
export type ImageSource =
  /** Loadable as written: a hosted image, or one the editor has no project to look in. */
  | { readonly kind: 'direct' }
  /** A project file, by the URL that loads it here. */
  | { readonly kind: 'file'; readonly url: string }
  /** The project's files are not read yet. */
  | { readonly kind: 'loading' }
  /** No project asset has this address. */
  | { readonly kind: 'missing' };

export type ResolveImage = (address: string) => ImageSource;

// A relative address the editor had to show with `./` may be an alias (`./~/assets/a.png`).
function lookupForms(address: string): readonly string[] {
  const plain = address.replace(/^\.\/(?=[@~]\/)/, '');
  try {
    const decoded = decodeURIComponent(plain);
    return decoded === plain ? [plain] : [plain, decoded];
  } catch {
    // A stray `%` is part of the file's name, not an encoding.
    return [plain];
  }
}

/** The project rel an address names from the entry in `folder`, among the files that exist. */
export function imageEntryOf(
  address: string,
  folder: string,
  entries: readonly WireAssetEntry[],
): Extract<WireAssetEntry, { readonly isDir: false }> | undefined {
  const candidates = lookupForms(address).flatMap((form) => assetRelCandidates(form, folder));
  for (const candidate of candidates) {
    const found = entries.find((entry) => entry.rel === candidate);
    if (found !== undefined && !found.isDir) {
      return found;
    }
  }
  return undefined;
}

/** Resolves addresses against the project's assets, which are the only files an image is ever loaded from. */
export function imageResolver(
  folder: string,
  entries: readonly WireAssetEntry[],
  urlOf: (entry: Extract<WireAssetEntry, { readonly isDir: false }>) => string,
): ResolveImage {
  return (address) => {
    if (isExternalAsset(address)) {
      return { kind: 'direct' };
    }
    // A listing always holds its roots, so none at all means it has not arrived.
    if (entries.length === 0) {
      return { kind: 'loading' };
    }
    const entry = imageEntryOf(address, folder, entries);
    return entry === undefined ? { kind: 'missing' } : { kind: 'file', url: urlOf(entry) };
  };
}

// Sets one attribute only when it differs, so a repeated pass changes nothing.
function put(element: Element, name: string, value: string | undefined): void {
  if (value === undefined) {
    if (element.hasAttribute(name)) {
      element.removeAttribute(name);
    }
  } else if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

/** The address an image is written with, whether or not it is dressed for show. */
export function writtenImageAddress(image: Element): string {
  return image.getAttribute(SHOWN_SOURCE) ?? image.getAttribute('src') ?? '';
}

/** Dresses an image to be shown; safe to repeat as the project's files change. */
export function showImage(image: Element, resolve: ResolveImage): void {
  const address = writtenImageAddress(image);
  if (address === '') {
    return;
  }
  const source = resolve(address);
  switch (source.kind) {
    case 'direct':
      put(image, 'src', address);
      put(image, SHOWN_SOURCE, undefined);
      put(image, SHOWN_STATE, undefined);
      return;
    case 'file':
      put(image, SHOWN_SOURCE, address);
      put(image, 'src', source.url);
      put(image, SHOWN_STATE, undefined);
      return;
    case 'loading':
    case 'missing':
      put(image, SHOWN_SOURCE, address);
      // No `src` at all: the written address must not be asked of the editor's own server.
      put(image, 'src', undefined);
      put(image, SHOWN_STATE, source.kind);
      return;
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

/** Gives an image its written address without asking the editor's own page to load it: only a loadable URL is set. */
export function showWrittenImage(image: Element, address: string, resolve: ResolveImage): void {
  image.setAttribute(SHOWN_SOURCE, address);
  showImage(image, resolve);
}

/** The editor's HTML with every image dressed to be shown. */
export function shownImagesHTML(html: string, resolve: ResolveImage, document: Document): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const images = template.content.querySelectorAll('img');
  if (images.length === 0) {
    return html;
  }
  for (const image of images) {
    showImage(image, resolve);
  }
  return template.innerHTML;
}

/** What the editor holds, with every image back at its written address. */
export function restoredImagesHTML(html: string, document: Document): string {
  if (!html.includes('data-stacki-')) {
    return html;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const image of template.content.querySelectorAll(`img[${SHOWN_SOURCE}]`)) {
    image.setAttribute('src', writtenImageAddress(image));
    image.removeAttribute(SHOWN_SOURCE);
    image.removeAttribute(SHOWN_STATE);
  }
  return template.innerHTML;
}

/** One image as markup to insert, already dressed to be shown. */
export function imageMarkup(image: { readonly address: string; readonly alt: string }, resolve: ResolveImage, document: Document): string {
  const template = document.createElement('template');
  const element = template.content.ownerDocument.createElement('img');
  element.setAttribute('src', image.address);
  element.setAttribute('alt', imageAltText(image.alt));
  template.content.append(element);
  showImage(element, resolve);
  return template.innerHTML;
}
