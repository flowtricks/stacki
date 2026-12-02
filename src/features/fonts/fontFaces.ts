// Drawing a font in itself without loading anything remote into the page: the host hands checked font bytes
// (a project file, Astro's downloaded copy, or a Fontsource preview it fetched and read), and the screen gives
// them to the browser as `FontFace` objects made from memory, under a private family name. No stylesheet, URL or
// network request is involved, so the app's content rules never need to allow a font host.
import { assert } from '../../../shared/core/assert';

export interface FaceBytes {
  /** One weight, or a variable font's range (`100 900`). */
  readonly weight: string;
  readonly style: 'normal' | 'italic';
  readonly bytes: Uint8Array;
}

/** Families registered at once; the oldest is removed from the document first. */
const FAMILIES_MAX = 48;
const families = new Map<string, Promise<string | undefined>>();
const faces = new Map<string, readonly FontFace[]>();
let counter = 0;

function forgetOldest(): void {
  for (const [key] of families) {
    if (families.size <= FAMILIES_MAX) {
      break;
    }
    families.delete(key);
    for (const face of faces.get(key) ?? []) {
      document.fonts.delete(face);
    }
    faces.delete(key);
  }
}

async function register(key: string, given: readonly FaceBytes[]): Promise<string | undefined> {
  assert(given.length > 0, 'A preview has at least one face');
  counter += 1;
  const name = `stacki-preview-${counter}`;
  const made: FontFace[] = [];
  for (const face of given) {
    // A copy: the browser takes the buffer, and the bytes may be a view into a larger one.
    const buffer = new ArrayBuffer(face.bytes.byteLength);
    new Uint8Array(buffer).set(face.bytes);
    const font = new FontFace(name, buffer, { weight: face.weight, style: face.style });
    try {
      await font.load();
    } catch (failure: unknown) {
      // The host read the file, but the browser may still refuse it (a format it cannot draw): no preview then.
      console.warn('A font preview could not be drawn.', failure);
      continue;
    }
    document.fonts.add(font);
    made.push(font);
  }
  faces.set(key, made);
  return made.length === 0 ? undefined : name;
}

/** The private family name the faces are drawn under, made once per key; undefined when none could be drawn. */
export function previewFamily(key: string, given: readonly FaceBytes[]): Promise<string | undefined> {
  const known = families.get(key);
  if (known !== undefined) {
    return known;
  }
  const made = register(key, given);
  families.set(key, made);
  forgetOldest();
  return made;
}

/** The CSS `font-family` for a preview: the private family, then a neutral backup while it loads. */
export function previewStack(family: string | undefined, fallback: string): string {
  return family === undefined ? fallback : `"${family}", ${fallback}`;
}
