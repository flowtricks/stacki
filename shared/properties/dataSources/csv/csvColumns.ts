// Column names: every column gets a unique, non-empty name, the same one every time the same
// header row is read.
//
//   - a header cell is trimmed;
//   - an empty one is named by its place, "Column 3";
//   - a repeated one keeps its name the first time and becomes "Name 2", "Name 3" after;
//   - a generated name never takes a name another header cell has written, so a later column
//     called "Column 3" keeps its own name.
//
// The names are reversible in the sense that matters: the header cell as written is kept beside
// the name (CsvColumn.header), and a write never touches a header cell nobody renamed.
// Names are data keys shared with the generated loader, so they are not translated.

import { assert } from '../../../core/assert';
import type { CsvColumn } from './csvTypes';

// i18n-ignore: Column names are data keys the generated loader writes too; never translated.
const placeName = (index: number): string => `Column ${index + 1}`;

/** Names for a header row's cells. */
export function namedColumns(headers: readonly string[]): readonly CsvColumn[] {
  const written = new Set(headers.map((header) => header.trim()).filter((name) => name !== ''));
  const taken = new Set<string>();
  // The suffix each repeated name reached: names are only ever taken, so the next search starts there and a header of
  // any number of repeats is named in one pass.
  const reached = new Map<string, number>();
  const columns = headers.map((header, index): CsvColumn => {
    const trimmed = header.trim();
    const wanted = trimmed === '' ? placeName(index) : trimmed;
    const name = freeName(wanted, { taken, written, own: trimmed === wanted, reached, namesMax: headers.length });
    taken.add(name);
    return { name, header };
  });
  assert(taken.size === columns.length, 'namedColumns: every name is unique');
  return columns;
}

/** Names for a file without a header row: "Column 1" to "Column n". */
export function placeColumns(count: number): readonly CsvColumn[] {
  assert(Number.isSafeInteger(count), 'placeColumns: a count is an integer');
  return Array.from({ length: count }, (_, index) => ({ name: placeName(index), header: undefined }));
}

// The wanted name if free, else the first "wanted n" that neither an earlier column took nor
// another header cell wrote. A name the header itself wrote may be the one other cells avoid.
function freeName(
  wanted: string,
  context: {
    readonly taken: ReadonlySet<string>;
    readonly written: ReadonlySet<string>;
    readonly own: boolean;
    readonly reached: Map<string, number>;
    readonly namesMax: number;
  },
): string {
  const blocked = (name: string): boolean => {
    if (context.taken.has(name)) {
      return true;
    }
    return !context.own && context.written.has(name);
  };
  if (!blocked(wanted)) {
    return wanted;
  }
  // At most one name per column is taken and one written, so a free suffix exists below this.
  const suffixMax = context.namesMax * 2 + 2;
  for (let suffix = context.reached.get(wanted) ?? 2; suffix <= suffixMax; suffix += 1) {
    const name = `${wanted} ${suffix}`;
    if (!context.taken.has(name) && !context.written.has(name)) {
      context.reached.set(wanted, suffix);
      return name;
    }
  }
  assert(false, 'freeName: a free suffix exists within the bound');
}
