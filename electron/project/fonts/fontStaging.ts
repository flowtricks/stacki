// Font files a person dropped or chose, checked and held until they confirm a setup. Nothing enters the
// project here: each file is read once, within the approved limits (20 MB a file, 20 files and 100 MB a
// batch), its contents checked to be the font its name says, and its bytes kept under their digest. A setup
// names files by that digest only, so it can never write bytes the person was not shown. The tables are read in a
// separate process with a time limit (fontReader.ts), so a hostile file cannot stall or crash the app.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { formatOfName, formatsAgree, type FontFormat } from '../../../shared/properties/fonts/fontFormat';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type { FontFileInspection, FontInspection, FontRefusal } from '../../../shared/properties/fonts/fontsContract';
import type { FontReader } from './fontReader';

export interface StagedFont {
  readonly digest: Digest;
  readonly name: string;
  readonly format: FontFormat;
  readonly bytes: Uint8Array;
  readonly stagedMs: number;
}

export function bytesDigest(bytes: Uint8Array): Digest {
  return toDigest(createHash('sha256').update(bytes).digest('hex'));
}

type Read = { readonly kind: 'bytes'; readonly bytes: Uint8Array } | { readonly kind: 'refused'; readonly reason: FontRefusal };

function readChosen(file: string, remaining: number): Read {
  let status: fs.Stats;
  try {
    status = fs.lstatSync(file);
  } catch {
    return { kind: 'refused', reason: 'unreadable' };
  }
  if (!status.isFile()) {
    return { kind: 'refused', reason: 'unreadable' };
  }
  if (status.size > FONT_LIMITS.fileBytesMax) {
    return { kind: 'refused', reason: 'too-large' };
  }
  if (status.size > remaining) {
    return { kind: 'refused', reason: 'batch-full' };
  }
  try {
    const bytes = fs.readFileSync(file);
    // The file may have grown since it was measured.
    if (bytes.length > FONT_LIMITS.fileBytesMax) {
      return { kind: 'refused', reason: 'too-large' };
    }
    return { kind: 'bytes', bytes };
  } catch {
    return { kind: 'refused', reason: 'unreadable' };
  }
}

/** A file to inspect: a path on this computer, or a project file that could not be reached (missing, outside, a link). */
export type ChosenFile = { readonly kind: 'path'; readonly path: string; readonly name: string } | { readonly kind: 'unreachable'; readonly name: string };

/** Project font files by digest, to say "already added" for identical bytes. Sizes are compared first. */
export type ExistingFonts = readonly { readonly file: string; readonly bytes: number; readonly digest: () => Digest | undefined }[];

export class FontStaging {
  private readonly staged = new Map<Digest, StagedFont>();

  constructor(
    private readonly reader: FontReader,
    private readonly now: () => number = Date.now,
  ) {}

  private forgetOld(): void {
    const cutoff = this.now() - FONT_LIMITS.stagedMsMax;
    for (const [digest, font] of this.staged) {
      if (font.stagedMs < cutoff || this.staged.size > FONT_LIMITS.stagedFilesMax) {
        this.staged.delete(digest);
      }
    }
  }

  get(digest: Digest): StagedFont | undefined {
    this.forgetOld();
    return this.staged.get(digest);
  }

  async inspect(paths: readonly string[], existing: ExistingFonts): Promise<FontInspection> {
    return this.inspectChosen(
      paths.map((file) => ({ kind: 'path', path: file, name: path.basename(file) })),
      existing,
    );
  }

  /** Files in order: a path to read, or one already refused (a project file that cannot be reached). */
  async inspectChosen(chosen: readonly ChosenFile[], existing: ExistingFonts): Promise<FontInspection> {
    this.forgetOld();
    let remaining: number = FONT_LIMITS.batchBytesMax;
    const files: FontFileInspection[] = [];
    for (const [index, each] of chosen.entries()) {
      const name = each.name.slice(0, FONT_LIMITS.nameCharsMax);
      if (index >= FONT_LIMITS.batchFilesMax) {
        files.push({ kind: 'refused', name, reason: 'batch-full' });
        continue;
      }
      if (each.kind === 'unreachable') {
        files.push({ kind: 'refused', name, reason: 'unreadable' });
        continue;
      }
      const inspected = await this.inspectOne(each.path, name, remaining, existing);
      remaining -= inspected.kind === 'ready' ? inspected.bytes : 0;
      files.push(inspected);
    }
    assert(files.length === chosen.length, 'Every chosen file gets an answer');
    return { files };
  }

  private async inspectOne(file: string, name: string, remaining: number, existing: ExistingFonts): Promise<FontFileInspection> {
    const named = formatOfName(name);
    if (named === 'collection') {
      return { kind: 'refused', name, reason: 'collection' };
    }
    if (named === undefined) {
      return { kind: 'refused', name, reason: 'not-font' };
    }
    const read = readChosen(file, remaining);
    if (read.kind === 'refused') {
      return { kind: 'refused', name, reason: read.reason };
    }
    const metadata = await this.reader(read.bytes);
    if (metadata.kind !== 'font') {
      return { kind: 'refused', name, reason: refusalOf(metadata.kind) };
    }
    if (!formatsAgree(named, metadata.metadata.format)) {
      return { kind: 'refused', name, reason: 'mismatch' };
    }
    const digest = bytesDigest(read.bytes);
    this.staged.set(digest, { digest, name, format: metadata.metadata.format, bytes: read.bytes, stagedMs: this.now() });
    const same = existing.find((each) => each.bytes === read.bytes.length && each.digest() === digest);
    return { kind: 'ready', token: digest, name, bytes: read.bytes.length, ...metadata.metadata, existing: same?.file };
  }
}

function refusalOf(kind: 'collection' | 'not-font' | 'damaged' | 'timeout'): FontRefusal {
  switch (kind) {
    case 'collection':
      return 'collection';
    case 'not-font':
      return 'not-font';
    case 'damaged':
    case 'timeout':
      return 'damaged';
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}
