// What a font file says about itself: its family, weight, style, variable axes (with their defaults), license
// text, the OpenType features it contains (GSUB and GPOS feature lists) and the characters it maps (cmap), read from
// its own tables. Hand-rolled (AGENTS.md §17): the four formats share one table layout, which WOFF and WOFF2
// wrap in compression that Node already has (zlib, Brotli). Every file is treated as hostile: each offset is
// checked against the bytes before it is read, tables and records are counted against FONT_LIMITS, and the
// decompressed size is capped before decompression starts. Any surprise is "damaged", never a crash.
import * as zlib from 'node:zlib';
import { assert } from '../../../shared/core/assert';
import { sniffFontFormat, type FontFormat } from '../../../shared/properties/fonts/fontFormat';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { CAPABILITY_LIMITS, mergedSpans, type CharacterSpan } from '../../../shared/properties/fonts/fontCapabilities';
import type { FontAxis, FontStyle } from '../../../shared/properties/fonts/fontsContract';

export interface FontMetadata {
  readonly format: FontFormat;
  readonly family: string | undefined;
  readonly weight: number | undefined;
  readonly style: FontStyle;
  readonly axes: readonly FontAxis[];
  /** Each axis's default value, by tag, from the same fvar records. */
  readonly axisDefaults: readonly { readonly tag: string; readonly value: number }[];
  readonly license: string | undefined;
  /** Feature tags of its GSUB and GPOS tables, sorted, each once. */
  readonly features: readonly string[];
  /** The characters its character map covers, as merged runs; empty when it has no map Stacki reads. */
  readonly characters: readonly CharacterSpan[];
}

export type MetadataRead = { readonly kind: 'font'; readonly metadata: FontMetadata } | { readonly kind: 'collection' | 'not-font' | 'damaged' };

/** A table's bytes, wherever the container kept them. */
type Tables = ReadonlyMap<string, Uint8Array>;

class Damaged extends Error {
  override readonly name = 'Damaged';
}

/** Bounded big-endian reads over one table or file. */
class Reader {
  constructor(private readonly bytes: Uint8Array) {}

  private check(offset: number, size: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + size > this.bytes.length) {
      throw new Damaged('A read leaves the data');
    }
  }

  u8(offset: number): number {
    this.check(offset, 1);
    return this.bytes[offset] ?? 0;
  }

  u16(offset: number): number {
    this.check(offset, 2);
    return ((this.bytes[offset] ?? 0) << 8) | (this.bytes[offset + 1] ?? 0);
  }

  u32(offset: number): number {
    this.check(offset, 4);
    return this.u16(offset) * 0x10000 + this.u16(offset + 2);
  }

  /** A 16.16 fixed-point number. */
  fixed(offset: number): number {
    const raw = this.u32(offset);
    const signed = raw >= 0x80000000 ? raw - 0x100000000 : raw;
    return Math.round((signed / 0x10000) * 1000) / 1000;
  }

  tag(offset: number): string {
    this.check(offset, 4);
    return String.fromCharCode(this.u8(offset), this.u8(offset + 1), this.u8(offset + 2), this.u8(offset + 3));
  }

  slice(offset: number, size: number): Uint8Array {
    this.check(offset, size);
    return this.bytes.subarray(offset, offset + size);
  }
}

function tableCount(count: number): number {
  if (count === 0 || count > FONT_LIMITS.tablesMax) {
    throw new Damaged('Too many or no tables');
  }
  return count;
}

function sfntTables(bytes: Uint8Array): Tables {
  const reader = new Reader(bytes);
  const count = tableCount(reader.u16(4));
  const tables = new Map<string, Uint8Array>();
  for (let index = 0; index < count; index += 1) {
    const entry = 12 + index * 16;
    tables.set(reader.tag(entry), reader.slice(reader.u32(entry + 8), reader.u32(entry + 12)));
  }
  return tables;
}

function inflated(compressed: Uint8Array, length: number, inflate: (input: Uint8Array, cap: number) => Buffer): Uint8Array {
  if (length > FONT_LIMITS.inflatedBytesMax) {
    throw new Damaged('A table claims to be too large');
  }
  try {
    const out = inflate(compressed, length);
    if (out.length !== length) {
      throw new Damaged('A table is not the size it claims');
    }
    return out;
  } catch (failure: unknown) {
    throw failure instanceof Damaged ? failure : new Damaged('A table does not decompress');
  }
}

function woffTables(bytes: Uint8Array): Tables {
  const reader = new Reader(bytes);
  const count = tableCount(reader.u16(12));
  const tables = new Map<string, Uint8Array>();
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    const entry = 44 + index * 20;
    const compressedLength = reader.u32(entry + 8);
    const length = reader.u32(entry + 12);
    total += length;
    if (total > FONT_LIMITS.inflatedBytesMax) {
      throw new Damaged('The tables are too large together');
    }
    const stored = reader.slice(reader.u32(entry + 4), compressedLength);
    tables.set(
      reader.tag(entry),
      compressedLength < length ? inflated(stored, length, (input, cap) => zlib.inflateSync(input, { maxOutputLength: cap })) : stored,
    );
  }
  return tables;
}

// WOFF2 names its common tables by an index into this list (the WOFF2 specification, 5.1).
const WOFF2_TAGS = (
  'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE ' +
  'GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar ' +
  'mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'
)
  .match(/.{4}\s?/g)
  ?.map((each) => each.slice(0, 4));

/** WOFF2's variable-length integer: at most five bytes, never with a leading zero byte. */
function base128(reader: Reader, at: number): { readonly value: number; readonly next: number } {
  let value = 0;
  for (let index = 0; index < 5; index += 1) {
    const byte = reader.u8(at + index);
    if (index === 0 && byte === 0x80) {
      throw new Damaged('A number starts with a zero byte');
    }
    if (value >= 0x2000000) {
      throw new Damaged('A number overflows');
    }
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      return { value, next: at + index + 1 };
    }
  }
  throw new Damaged('A number runs past five bytes');
}

function woff2Tables(bytes: Uint8Array): Tables {
  assert(WOFF2_TAGS?.length === 63, 'WOFF2 knows 63 table tags');
  const reader = new Reader(bytes);
  const count = tableCount(reader.u16(12));
  const compressedLength = reader.u32(20);
  const directory: { readonly tag: string; readonly length: number }[] = [];
  let at = 48;
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    const flags = reader.u8(at);
    at += 1;
    const known = flags & 0x3f;
    let tag = WOFF2_TAGS[known];
    if (known === 0x3f) {
      tag = reader.tag(at);
      at += 4;
    }
    if (tag === undefined) {
      throw new Damaged('An unknown table index');
    }
    const original = base128(reader, at);
    at = original.next;
    const version = (flags >> 6) & 0x3;
    // `glyf` and `loca` are transformed unless marked 3; every other table only when marked other than 0.
    const transformed = tag === 'glyf' || tag === 'loca' ? version !== 3 : version !== 0;
    let length = original.value;
    if (transformed) {
      const transform = base128(reader, at);
      at = transform.next;
      length = transform.value;
    }
    total += length;
    if (total > FONT_LIMITS.inflatedBytesMax) {
      throw new Damaged('The tables are too large together');
    }
    directory.push({ tag, length });
  }
  const stream = inflated(reader.slice(at, compressedLength), total, (input, cap) => zlib.brotliDecompressSync(input, { maxOutputLength: cap }));
  const tables = new Map<string, Uint8Array>();
  let offset = 0;
  for (const entry of directory) {
    tables.set(entry.tag, stream.subarray(offset, offset + entry.length));
    offset += entry.length;
  }
  assert(offset === stream.length, 'The tables fill the decompressed data');
  return tables;
}

function decodeName(bytes: Uint8Array, platform: number): string {
  if (platform === 1) {
    // Mac Roman: the printable ASCII range is the same, and names outside it are rare and only shown.
    return String.fromCharCode(...bytes);
  }
  let out = '';
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    out += String.fromCharCode(((bytes[index] ?? 0) << 8) | (bytes[index + 1] ?? 0));
  }
  return out;
}

// The best record of each name: English Windows first, then any Windows or Unicode, then Mac.
function namesOf(table: Uint8Array | undefined): ReadonlyMap<number, string> {
  const names = new Map<number, { readonly text: string; readonly rank: number }>();
  if (table === undefined) {
    return new Map();
  }
  const reader = new Reader(table);
  const count = reader.u16(2);
  if (count > FONT_LIMITS.nameRecordsMax) {
    throw new Damaged('Too many names');
  }
  const storage = reader.u16(4);
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 12;
    const platform = reader.u16(entry);
    const language = reader.u16(entry + 4);
    const id = reader.u16(entry + 6);
    const rank = platform === 3 && language === 0x409 ? 0 : platform === 3 || platform === 0 ? 1 : platform === 1 ? 2 : 3;
    const wanted = id === 1 || id === 2 || id === 13 || id === 16 || id === 17;
    const best = names.get(id);
    if (wanted && rank < 3 && (best === undefined || rank < best.rank)) {
      const text = decodeName(reader.slice(storage + reader.u16(entry + 10), reader.u16(entry + 8)), platform);
      names.set(id, { text: text.replace(/[\u0000-\u001f]/g, ' ').trim(), rank });
    }
  }
  return new Map([...names].map(([id, name]) => [id, name.text]));
}

function axisRecords(table: Uint8Array | undefined): readonly { readonly tag: string; readonly min: number; readonly value: number; readonly max: number }[] {
  if (table === undefined) {
    return [];
  }
  const reader = new Reader(table);
  const offset = reader.u16(4);
  const count = reader.u16(8);
  const size = reader.u16(10);
  if (count > FONT_LIMITS.axesMax || size < 20) {
    throw new Damaged('An unusual variation table');
  }
  return Array.from({ length: count }, (_, index) => {
    const entry = offset + index * size;
    return { tag: reader.tag(entry), min: reader.fixed(entry + 4), value: reader.fixed(entry + 8), max: reader.fixed(entry + 12) };
  });
}

/** The feature tags of a GSUB or GPOS table's FeatureList: header, then the list at its offset (OpenType 1.9). */
function featureTagsOf(table: Uint8Array | undefined): readonly string[] {
  if (table === undefined) {
    return [];
  }
  const reader = new Reader(table);
  const list = reader.u16(6);
  const count = reader.u16(list);
  if (count > CAPABILITY_LIMITS.featuresMax * 4) {
    throw new Damaged('An unusual feature list');
  }
  const tags = new Set<string>();
  for (let index = 0; index < count; index += 1) {
    const tag = reader.tag(list + 2 + index * 6);
    if (/^[A-Za-z0-9 ]{4}$/.test(tag)) {
      tags.add(tag);
    }
  }
  return [...tags].slice(0, CAPABILITY_LIMITS.featuresMax);
}

/** The character runs of one cmap subtable: format 12 groups, or format 4 segments (the end marker left out). */
function subtableSpans(reader: Reader, at: number): readonly CharacterSpan[] {
  const format = reader.u16(at);
  const spans: CharacterSpan[] = [];
  if (format === 12) {
    const groups = reader.u32(at + 12);
    if (groups > CAPABILITY_LIMITS.spansMax * 8) {
      throw new Damaged('An unusual character map');
    }
    for (let index = 0; index < groups; index += 1) {
      const first = reader.u32(at + 16 + index * 12);
      const last = reader.u32(at + 20 + index * 12);
      if (first <= last && last <= CAPABILITY_LIMITS.codePointMax) {
        spans.push({ first, last });
      }
    }
    return spans;
  }
  if (format === 4) {
    const segments = Math.floor(reader.u16(at + 6) / 2);
    for (let index = 0; index < segments; index += 1) {
      const last = reader.u16(at + 14 + index * 2);
      const first = reader.u16(at + 16 + segments * 2 + index * 2);
      if (first <= last && !(first === 0xffff && last === 0xffff)) {
        spans.push({ first, last });
      }
    }
  }
  return spans;
}

/** The characters a font maps: the Unicode subtable that reaches furthest (full repertoire first, then BMP). */
function charactersOf(table: Uint8Array | undefined): readonly CharacterSpan[] {
  if (table === undefined) {
    return [];
  }
  const reader = new Reader(table);
  const count = reader.u16(2);
  if (count > 64) {
    throw new Damaged('An unusual character map');
  }
  const records = Array.from({ length: count }, (_, index) => ({
    platform: reader.u16(4 + index * 8),
    encoding: reader.u16(6 + index * 8),
    offset: reader.u32(8 + index * 8),
  }));
  const rank = (record: { readonly platform: number; readonly encoding: number }): number => {
    if ((record.platform === 3 && record.encoding === 10) || (record.platform === 0 && (record.encoding === 4 || record.encoding === 6))) {
      return 2;
    }
    return (record.platform === 3 && record.encoding === 1) || record.platform === 0 ? 1 : 0;
  };
  const best = [...records].filter((record) => rank(record) > 0).sort((first, second) => rank(second) - rank(first))[0];
  return best === undefined ? [] : mergedSpans(subtableSpans(reader, best.offset));
}

function bounded(value: string | undefined, max: number): string | undefined {
  return value === undefined || value.length === 0 ? undefined : value.slice(0, max);
}

function metadataOf(format: FontFormat, tables: Tables): FontMetadata {
  const head = tables.get('head');
  // Every font has a head table, and it carries this fixed number: its absence means it is not a font.
  if (head === undefined || new Reader(head).u32(12) !== 0x5f0f3cf5) {
    throw new Damaged('No font header');
  }
  const names = namesOf(tables.get('name'));
  const os2 = tables.get('OS/2');
  const os2Reader = os2 === undefined ? undefined : new Reader(os2);
  const weight = os2Reader?.u16(4);
  const selection = os2 !== undefined && os2.length >= 64 ? os2Reader?.u16(62) : undefined;
  const macStyle = new Reader(head).u16(44);
  const italic = selection === undefined ? (macStyle & 0x2) !== 0 : (selection & 0x201) !== 0;
  const license = [names.get(13), names.get(14)].filter((each) => each !== undefined).join(' ');
  const axes = axisRecords(tables.get('fvar'));
  return {
    format,
    family: bounded(names.get(16) ?? names.get(1), FONT_LIMITS.nameCharsMax),
    weight: weight !== undefined && weight >= 1 && weight <= 1000 ? weight : undefined,
    style: italic ? 'italic' : 'normal',
    axes: axes.map(({ tag, min, max }) => ({ tag, min, max })),
    axisDefaults: axes.map(({ tag, value }) => ({ tag, value })),
    license: bounded(license, FONT_LIMITS.licenseCharsMax),
    features: [...new Set([...featureTagsOf(tables.get('GSUB')), ...featureTagsOf(tables.get('GPOS'))])].sort().slice(0, CAPABILITY_LIMITS.featuresMax),
    characters: charactersOf(tables.get('cmap')),
  };
}

export function readFontMetadata(bytes: Uint8Array): MetadataRead {
  assert(bytes.length <= FONT_LIMITS.fileBytesMax, 'A font is read only within the upload limit');
  const sniff = sniffFontFormat(bytes);
  if (sniff.kind !== 'font') {
    return { kind: sniff.kind === 'collection' ? 'collection' : 'not-font' };
  }
  try {
    const reader = new Reader(bytes);
    // A WOFF that wraps a collection is still a collection.
    if (sniff.format !== 'ttf' && sniff.format !== 'otf' && reader.tag(4) === 'ttcf') {
      return { kind: 'collection' };
    }
    const tables = sniff.format === 'woff2' ? woff2Tables(bytes) : sniff.format === 'woff' ? woffTables(bytes) : sfntTables(bytes);
    return { kind: 'font', metadata: metadataOf(sniff.format, tables) };
  } catch (failure: unknown) {
    if (failure instanceof Damaged) {
      return { kind: 'damaged' };
    }
    throw failure;
  }
}
