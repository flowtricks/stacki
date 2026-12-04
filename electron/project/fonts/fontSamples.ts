// A configured font's own files, so the screen can draw its name and sample text in it. Nothing remote is loaded
// into the page: an uploaded font's files are read from the project; an online font is drawn from the copies
// Astro's dev server already downloaded (`.astro/fonts`, or the build cache in `node_modules/.astro/fonts`),
// matched by the family name inside each file; and only when the person agreed to contact Fontsource, from a
// Fontsource preview (fontOnline.ts). Every file is read in the separate reading process and must be the font it
// claims; each is bounded, and so is the whole set. Without a file the screen shows a neutral "Aa" and why.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { catalogFamilyNamed } from '../../../shared/properties/fonts/fontCatalog';
import { SAMPLE_LIMITS, type FontSample, type FontSampleRequest, type SampleFace, type SampleMissing } from '../../../shared/properties/fonts/fontChanges';
import { formatOfName, formatsAgree } from '../../../shared/properties/fonts/fontFormat';
import type { FontFamilyView, FontStyle } from '../../../shared/properties/fonts/fontsContract';
import { projectPath } from '../seo/seoFiles';
import type { OnlineFonts } from './fontOnline';
import type { FontReader } from './fontReader';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

export interface SampleContext {
  readonly root: string;
  readonly reader: FontReader;
  readonly online: OnlineFonts;
  /** What is known of Astro's cached files, by path, size and time, so they are read once. */
  readonly memo: Map<string, CachedFace | undefined>;
}

export interface CachedFace {
  readonly family: string;
  readonly weight: string;
  readonly style: FontStyle;
}

/** The memo is bounded: past this, the oldest entries are forgotten. */
const MEMO_MAX = 2_000;
const CACHE_FOLDERS = ['.astro/fonts', 'node_modules/.astro/fonts'] as const;

function readBounded(absolute: string): Uint8Array | undefined {
  try {
    const status = fs.lstatSync(absolute);
    if (!status.isFile() || status.size > SAMPLE_LIMITS.faceBytesMax) {
      return undefined;
    }
    return fs.readFileSync(absolute);
  } catch {
    return undefined;
  }
}

/** Adds a face while the set stays within its bounds; false once it is full. */
function added(faces: SampleFace[], face: SampleFace): boolean {
  const total = faces.reduce((sum, each) => sum + each.bytes.length, 0);
  if (faces.length >= SAMPLE_LIMITS.facesMax || total + face.bytes.length > SAMPLE_LIMITS.totalBytesMax) {
    return false;
  }
  faces.push(face);
  return true;
}

async function localFaces(context: SampleContext, family: Family): Promise<FontSample> {
  const faces: SampleFace[] = [];
  let reason: SampleMissing = 'no-file';
  for (const face of family.faces.slice(0, SAMPLE_LIMITS.facesMax)) {
    const absolute = projectPath(context.root, face.file);
    const bytes = absolute === undefined ? undefined : readBounded(absolute);
    if (bytes === undefined) {
      reason = face.bytes !== undefined && face.bytes > SAMPLE_LIMITS.faceBytesMax ? 'too-large' : reason;
      continue;
    }
    const read = await context.reader(bytes);
    if (read.kind !== 'font') {
      reason = 'unreadable';
      continue;
    }
    const style: FontStyle = face.style === 'italic' ? 'italic' : 'normal';
    if (!added(faces, { weight: face.weight ?? String(read.metadata.weight ?? 400), style, bytes })) {
      break;
    }
  }
  return faces.length > 0 ? { kind: 'faces', faces } : { kind: 'missing', reason };
}

function rangeOf(read: Extract<Awaited<ReturnType<FontReader>>, { readonly kind: 'font' }>): string {
  const axis = read.metadata.axes.find((each) => each.tag === 'wght');
  if (axis !== undefined && axis.min < axis.max) {
    return `${Math.max(1, Math.round(axis.min))} ${Math.min(1000, Math.round(axis.max))}`;
  }
  return String(read.metadata.weight ?? 400);
}

async function cachedFace(context: SampleContext, absolute: string): Promise<CachedFace | undefined> {
  let key: string;
  try {
    const status = fs.statSync(absolute);
    key = `${absolute}\0${status.size}\0${status.mtimeMs}`;
  } catch {
    return undefined;
  }
  if (context.memo.has(key)) {
    return context.memo.get(key);
  }
  const bytes = readBounded(absolute);
  const read = bytes === undefined ? undefined : await context.reader(bytes);
  const face =
    read?.kind === 'font' && read.metadata.family !== undefined
      ? { family: read.metadata.family, weight: rangeOf(read), style: read.metadata.style }
      : undefined;
  context.memo.set(key, face);
  for (const oldest of context.memo.keys()) {
    if (context.memo.size <= MEMO_MAX) {
      break;
    }
    context.memo.delete(oldest);
  }
  return face;
}

/** Faces of the family among Astro's downloaded copies. */
async function astroCacheFaces(context: SampleContext, family: Family): Promise<readonly SampleFace[]> {
  const faces: SampleFace[] = [];
  let looked = 0;
  for (const folder of CACHE_FOLDERS) {
    const absolute = projectPath(context.root, folder);
    let names: readonly string[] = [];
    try {
      names = absolute === undefined ? [] : fs.readdirSync(absolute).sort();
    } catch {
      continue;
    }
    for (const name of names) {
      if (looked >= SAMPLE_LIMITS.cacheFilesMax || absolute === undefined) {
        break;
      }
      const format = formatOfName(name);
      if (format === undefined || format === 'collection') {
        continue;
      }
      looked += 1;
      const file = path.join(absolute, name);
      const face = await cachedFace(context, file);
      if (face === undefined || face.family.toLowerCase() !== family.name.toLowerCase()) {
        continue;
      }
      if (faces.some((each) => each.weight === face.weight && each.style === face.style)) {
        continue;
      }
      const bytes = readBounded(file);
      if (bytes !== undefined && !added(faces, { weight: face.weight, style: face.style, bytes })) {
        return faces;
      }
    }
  }
  return faces;
}

/** Fontsource previews of the weights the entry loads, upright first; at most four files. */
async function previewFaces(context: SampleContext, family: Family): Promise<readonly SampleFace[]> {
  const catalog = await context.online.catalog();
  const found = catalog.ok ? catalogFamilyNamed(catalog.value.families, family.name) : undefined;
  if (found === undefined) {
    return [];
  }
  const weights = (family.weights ?? ['400']).map(Number).filter((weight) => found.weights.includes(weight));
  const styles: readonly FontStyle[] = (family.styles ?? ['normal']).includes('italic') && found.styles.includes('italic') ? ['normal', 'italic'] : ['normal'];
  const faces: SampleFace[] = [];
  for (const style of styles) {
    for (const weight of (weights.length === 0 ? [found.weights[0] ?? 400] : weights).slice(0, 4)) {
      if (faces.length >= 4) {
        return faces;
      }
      const preview = await context.online.preview({ kind: 'fontsource', id: found.id, subset: found.defaultSubset, weight, style });
      if (preview.ok) {
        added(faces, { weight: String(weight), style, bytes: preview.value.bytes });
      }
    }
  }
  return faces;
}

export async function sampleOf(context: SampleContext, family: Family, request: FontSampleRequest): Promise<FontSample> {
  assert(family.cssVariable === request.cssVariable, 'A sample is of the font asked for');
  if (family.provider === 'local') {
    return localFaces(context, family);
  }
  const cached = await astroCacheFaces(context, family);
  if (cached.length > 0) {
    return { kind: 'faces', faces: cached };
  }
  if (!request.online || (family.provider !== 'google' && family.provider !== 'fontsource')) {
    return { kind: 'missing', reason: request.online ? 'not-downloaded' : 'online-off' };
  }
  const previews = await previewFaces(context, family);
  return previews.length > 0 ? { kind: 'faces', faces: previews } : { kind: 'missing', reason: 'not-downloaded' };
}

// ---------------------------------------------------------------------------
// A font file not set up yet (a loose file's row), drawn in itself before the person sets it up
// ---------------------------------------------------------------------------

export const FILE_SAMPLE_LIMITS = {
  /** Files read at once: each is a trip to the separate reading process. */
  concurrentMax: 2,
  /** Reads waiting their turn; past this a preview is refused rather than queued without end. */
  waitingMax: 64,
} as const satisfies Record<string, number>;

/** A small bounded queue: at most `concurrentMax` reads at once, at most `waitingMax` waiting. */
export class SampleQueue {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  async run(read: () => Promise<FontSample>): Promise<FontSample> {
    if (this.running >= FILE_SAMPLE_LIMITS.concurrentMax) {
      if (this.waiting.length >= FILE_SAMPLE_LIMITS.waitingMax) {
        // Too much asked at once: the row keeps its plain "Aa" and may ask again when scrolled back into view.
        return { kind: 'missing', reason: 'unreadable' };
      }
      await new Promise<void>((resolve) => {
        this.waiting.push(resolve);
      });
    }
    this.running += 1;
    assert(this.running <= FILE_SAMPLE_LIMITS.concurrentMax, 'File previews stay within their concurrency');
    try {
      return await read();
    } finally {
      this.running -= 1;
      assert(this.running >= 0, 'A finished read was running');
      this.waiting.shift()?.();
    }
  }
}

export async function fileSampleOf(context: Pick<SampleContext, 'root' | 'reader'>, file: string): Promise<FontSample> {
  const format = formatOfName(file);
  if (format === undefined || format === 'collection') {
    return { kind: 'missing', reason: 'unreadable' };
  }
  const absolute = projectPath(context.root, file);
  if (absolute === undefined) {
    return { kind: 'missing', reason: 'no-file' };
  }
  let size: number;
  try {
    const status = fs.lstatSync(absolute);
    if (!status.isFile()) {
      return { kind: 'missing', reason: 'no-file' };
    }
    size = status.size;
  } catch {
    return { kind: 'missing', reason: 'no-file' };
  }
  if (size > SAMPLE_LIMITS.faceBytesMax) {
    return { kind: 'missing', reason: 'too-large' };
  }
  const bytes = readBounded(absolute);
  if (bytes === undefined) {
    return { kind: 'missing', reason: 'unreadable' };
  }
  const read = await context.reader(bytes);
  if (read.kind !== 'font' || !formatsAgree(format, read.metadata.format)) {
    return { kind: 'missing', reason: 'unreadable' };
  }
  const face: SampleFace = { weight: rangeOf(read), style: read.metadata.style === 'italic' ? 'italic' : 'normal', bytes };
  assert(face.bytes.length <= SAMPLE_LIMITS.faceBytesMax, 'A preview face is within its bound');
  return { kind: 'faces', faces: [face] };
}
