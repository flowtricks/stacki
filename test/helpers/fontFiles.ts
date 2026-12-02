// Small synthetic font files for the font tests: just the tables Stacki reads (head, name, OS/2 and, for a
// variable font, fvar), wrapped as TTF, OTF, WOFF or WOFF2 the way each format's specification lays them out.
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
  if (spec.weightRange !== undefined) {
    tables.set('fvar', fvarTable(spec.weightRange));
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

const WOFF2_INDEX: Readonly<Record<string, number>> = { head: 1, name: 5, 'OS/2': 6, fvar: 47 };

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
