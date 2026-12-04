// Small synthetic font files for the font tests: just the tables Stacki reads (head, name, OS/2 and, for a
// variable font, fvar; when asked, a GSUB feature list and a format 12 character map), wrapped as TTF, OTF, WOFF or WOFF2 the way each format's specification lays them out.
// Real glyphs are not needed: the reader looks only at names and style. One real WOFF2 (Inter, SIL Open Font
// License) lives in studio/test/fixtures/site for the build test.
import * as zlib from 'node:zlib';

export interface FontSpec {
  readonly family?: string;
  readonly weight?: number;
  readonly italic?: boolean;
  readonly license?: string;
  /** A variable font's weight range. */
  readonly weightRange?: readonly [number, number];
  /** A variable font's axes with their defaults; takes the place of `weightRange`. */
  readonly axes?: readonly { readonly tag: string; readonly min: number; readonly default: number; readonly max: number }[];
  /** OpenType feature tags for a GSUB table's feature list. */
  readonly features?: readonly string[];
  /** Characters the font maps, as first and last code point, for a format 12 cmap. */
  readonly characters?: readonly (readonly [number, number])[];
  readonly outlines?: 'ttf' | 'otf';
}

function uint16(value: number): Buffer {
  const out = Buffer.alloc(2);
  out.writeUInt16BE(value);
  return out;
}

function uint32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0);
  return out;
}

function fixed(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeInt32BE(Math.round(value * 0x10000));
  return out;
}

function headTable(style: { readonly italic: boolean }): Buffer {
  const table = Buffer.alloc(54);
  table.writeUInt32BE(0x00010000, 0);
  table.writeUInt32BE(0x5f0f3cf5, 12);
  table.writeUInt16BE(1000, 18);
  table.writeUInt16BE(style.italic ? 2 : 0, 44);
  return table;
}

function nameTable(names: ReadonlyMap<number, string>): Buffer {
  const strings = [...names].map(([id, text]) => ({ id, bytes: Buffer.from(text, 'utf16le').swap16() }));
  const header = [uint16(0), uint16(strings.length), uint16(6 + strings.length * 12)];
  let offset = 0;
  const records = strings.map((each) => {
    const record = Buffer.concat([uint16(3), uint16(1), uint16(0x409), uint16(each.id), uint16(each.bytes.length), uint16(offset)]);
    offset += each.bytes.length;
    return record;
  });
  return Buffer.concat([...header, ...records, ...strings.map((each) => each.bytes)]);
}

function os2Table(face: { readonly weight: number; readonly italic: boolean }): Buffer {
  const table = Buffer.alloc(78);
  table.writeUInt16BE(4, 0);
  table.writeUInt16BE(face.weight, 4);
  table.writeUInt16BE(face.italic ? 1 : 0x40, 62);
  return table;
}

function fvarTable(range: readonly [number, number]): Buffer {
  return Buffer.concat([
    uint16(1),
    uint16(0),
    uint16(16),
    uint16(2),
    uint16(1),
    uint16(20),
    uint16(0),
    uint16(8),
    Buffer.from('wght'),
    fixed(range[0]),
    fixed(400),
    fixed(range[1]),
    uint16(0),
    uint16(256),
  ]);
}

function axesTable(axes: NonNullable<FontSpec['axes']>): Buffer {
  const records = axes.map((axis) => Buffer.concat([Buffer.from(axis.tag), fixed(axis.min), fixed(axis.default), fixed(axis.max), uint16(0), uint16(256)]));
  return Buffer.concat([uint16(1), uint16(0), uint16(16), uint16(2), uint16(axes.length), uint16(20), uint16(0), uint16(8 + axes.length * 4), ...records]);
}

/** GSUB 1.0: header with the feature list at offset 10; each record a tag and an empty feature table offset. */
function gsubTable(features: readonly string[]): Buffer {
  const list = Buffer.concat([uint16(features.length), ...features.map((tag) => Buffer.concat([Buffer.from(tag), uint16(0)]))]);
  return Buffer.concat([uint16(1), uint16(0), uint16(0), uint16(10), uint16(0), list]);
}

/** cmap with one Windows full-repertoire subtable, format 12. */
function cmapTable(characters: readonly (readonly [number, number])[]): Buffer {
  const groups = characters.map(([first, last], index) => Buffer.concat([uint32(first), uint32(last), uint32(index + 1)]));
  const subtable = Buffer.concat([uint16(12), uint16(0), uint32(16 + groups.length * 12), uint32(0), uint32(groups.length), ...groups]);
  return Buffer.concat([uint16(0), uint16(1), uint16(3), uint16(10), uint32(12), subtable]);
}

export function fontTables(spec: FontSpec): ReadonlyMap<string, Buffer> {
  const names = new Map<number, string>();
  if (spec.family !== undefined) {
    names.set(1, spec.family);
    names.set(2, spec.italic === true ? 'Italic' : 'Regular');
  }
  if (spec.license !== undefined) {
    names.set(13, spec.license);
  }
  const tables = new Map<string, Buffer>([
    ['head', headTable({ italic: spec.italic === true })],
    ['name', nameTable(names)],
    ['OS/2', os2Table({ weight: spec.weight ?? 400, italic: spec.italic === true })],
  ]);
  if (spec.axes !== undefined) {
    tables.set('fvar', axesTable(spec.axes));
  } else if (spec.weightRange !== undefined) {
    tables.set('fvar', fvarTable(spec.weightRange));
  }
  if (spec.features !== undefined) {
    tables.set('GSUB', gsubTable(spec.features));
  }
  if (spec.characters !== undefined) {
    tables.set('cmap', cmapTable(spec.characters));
  }
  return tables;
}

function padded(bytes: Buffer): Buffer {
  return bytes.length % 4 === 0 ? bytes : Buffer.concat([bytes, Buffer.alloc(4 - (bytes.length % 4))]);
}

export function sfnt(spec: FontSpec): Buffer {
  const tables = [...fontTables(spec)];
  const version = spec.outlines === 'otf' ? Buffer.from('OTTO') : uint32(0x00010000);
  const header = Buffer.concat([version, uint16(tables.length), uint16(0), uint16(0), uint16(0)]);
  let offset = 12 + tables.length * 16;
  const directory = tables.map(([tag, bytes]) => {
    const entry = Buffer.concat([Buffer.from(tag), uint32(0), uint32(offset), uint32(bytes.length)]);
    offset += padded(bytes).length;
    return entry;
  });
  return Buffer.concat([header, ...directory, ...tables.map(([, bytes]) => padded(bytes))]);
}

export function woff(spec: FontSpec): Buffer {
  const tables = [...fontTables(spec)];
  const stored = tables.map(([tag, bytes]) => {
    const compressed = zlib.deflateSync(bytes);
    return { tag, bytes, data: compressed.length < bytes.length ? compressed : bytes };
  });
  let offset = 44 + tables.length * 20;
  const directory = stored.map((each) => {
    const entry = Buffer.concat([Buffer.from(each.tag), uint32(offset), uint32(each.data.length), uint32(each.bytes.length), uint32(0)]);
    offset += padded(each.data).length;
    return entry;
  });
  const header = Buffer.concat([
    Buffer.from('wOFF'),
    uint32(0x00010000),
    uint32(offset),
    uint16(tables.length),
    uint16(0),
    uint32(0),
    uint16(1),
    uint16(0),
    uint32(0),
    uint32(0),
    uint32(0),
    uint32(0),
    uint32(0),
  ]);
  return Buffer.concat([header, ...directory, ...stored.map((each) => padded(each.data))]);
}

const WOFF2_INDEX: Readonly<Record<string, number>> = { cmap: 0, head: 1, name: 5, 'OS/2': 6, GSUB: 28, fvar: 47 };

function base128(value: number): Buffer {
  const bytes = [value & 0x7f];
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) {
    bytes.unshift((rest & 0x7f) | 0x80);
  }
  return Buffer.from(bytes);
}

export function woff2(spec: FontSpec): Buffer {
  const tables = [...fontTables(spec)];
  const directory = Buffer.concat(tables.map(([tag, bytes]) => Buffer.concat([Buffer.from([WOFF2_INDEX[tag] ?? 0]), base128(bytes.length)])));
  const stream = zlib.brotliCompressSync(Buffer.concat(tables.map(([, bytes]) => bytes)));
  const header = Buffer.concat([
    Buffer.from('wOF2'),
    uint32(0x00010000),
    uint32(48 + directory.length + stream.length),
    uint16(tables.length),
    uint16(0),
    uint32(0),
    uint32(stream.length),
    uint16(1),
    uint16(0),
    uint32(0),
    uint32(0),
    uint32(0),
    uint32(0),
    uint32(0),
  ]);
  return Buffer.concat([header, directory, stream]);
}
