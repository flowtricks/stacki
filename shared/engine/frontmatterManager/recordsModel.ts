// A list of records as the Variables section edits it: `const features = [{ heading: "Global", icon: featureGlobal,
// text: lorem }, …]`. Each item is a row, each key a column, each field a cell typed by its own value: words, a
// number, a switch, a name it reads (`featureGlobal`, `lorem`), or code kept as written (`lorem.replace(…)`).
//
// What the model cannot represent never reaches it: readStaticValue (staticValue.ts) reads only a list whose every
// item is an object as records, and a field it cannot read as a literal is a reference or an expression cell, never
// a reason to drop the list to code.
//
// An edit here is the new text of the whole value, made by splicing only the bytes it changes into the value as
// written: one cell's text, one row moved, removed or added. The planner (valueEdit.ts planValueEdit) then reads that
// text and the old one as data and writes the smallest change, so every other byte, comment and line of the list
// stays as the person wrote it. Pure: values and text in, text or a stated problem out.
import { parser } from '@lezer/javascript';
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import { FRONTMATTER_MANAGER_LIMITS } from './managerLimits';
import { appliedChanges } from './textChanges';
import { quoted } from './valueEdit';
import { isRecordList } from './staticValue';
import type { StaticField, StaticValue, TextChange } from './managerTypes';

type ArrayValue = Extract<StaticValue, { readonly kind: 'array' }>;
export type RecordValue = Extract<StaticValue, { readonly kind: 'object' }>;
type Quote = '"' | "'" | '`';

/** What a cell holds, as the editor draws it. `list` and `object` are literals nested in a cell, shown as their code. */
export type CellKind = 'text' | 'number' | 'switch' | 'null' | 'reference' | 'expression' | 'list' | 'object';

/** One key of the records, with the kind most of its cells hold: what a new row's cell starts as. */
export interface RecordColumn {
  readonly key: string;
  /** How the key is written where it first appears: a bare name, or quoted. */
  readonly keyQuote: '"' | "'" | undefined;
  readonly kind: CellKind;
  /** The name most of the column's reference cells read, for a new row's cell; undefined without one. */
  readonly reference: string | undefined;
}

export interface RecordsModel {
  readonly list: ArrayValue;
  readonly rows: readonly RecordValue[];
  /** Every key any row has, in the order they first appear. */
  readonly columns: readonly RecordColumn[];
  /** The quote most of the list's words are written in: a new word is written in it. */
  readonly quote: Quote;
}

export type RecordsProblem = { readonly code: 'not-records' };

/** The value of the variable as the file writes it: its text, and the file offset its first character is at. */
export interface ValueText {
  readonly text: string;
  readonly from: number;
}

export type RecordEdit =
  /** The cell of `key` in row `row` becomes `text` (code, as cellText writes it); a row without the key gains it. */
  | { readonly kind: 'cell'; readonly row: number; readonly key: string; readonly text: string }
  /** Row `source` dropped at gap `gap`: 0 before the first row, the row count after the last, measured before it leaves. */
  | { readonly kind: 'move'; readonly source: number; readonly gap: number }
  | { readonly kind: 'remove'; readonly row: number }
  /** A row after the last one, shaped like the rows already there (newRowText). */
  | { readonly kind: 'add' };

export type RecordEditProblem = { readonly code: 'no-row' } | { readonly code: 'no-change' } | { readonly code: 'stale' };

/** The rows and columns of `value`, or why it is not a list of records. */
export function readRecords(value: StaticValue): Result<RecordsModel, RecordsProblem> {
  if (value.kind !== 'array' || !isRecordList(value)) {
    return err({ code: 'not-records' });
  }
  const rows = value.items.filter((item): item is RecordValue => item.kind === 'object');
  assert(rows.length === value.items.length, 'Every item of a record list is an object');
  assert(rows.length <= FRONTMATTER_MANAGER_LIMITS.valueEntriesMax, 'A record list is bounded by the read');
  return ok({ list: value, rows, columns: columnsOf(rows), quote: quoteOf(rows) });
}

/** The kind a cell's value is drawn as. */
export function cellKindOf(value: StaticValue): CellKind {
  switch (value.kind) {
    case 'string':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'switch';
    case 'null':
      return 'null';
    case 'reference':
      return 'reference';
    case 'expression':
      return 'expression';
    case 'array':
      return 'list';
    case 'object':
      return 'object';
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

/** The cell of `key` in `row`, or undefined when the row does not write that key. */
export function cellOf(row: RecordValue, key: string): StaticField | undefined {
  return row.fields.find((field) => field.key === key);
}

/** What a person puts in a cell, before it is code. */
export type CellInput =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'switch'; readonly value: boolean }
  | { readonly kind: 'reference'; readonly name: string }
  | { readonly kind: 'code'; readonly text: string };

export type CellProblem =
  { readonly code: 'empty-code' } | { readonly code: 'invalid-code' } | { readonly code: 'invalid-name' } | { readonly code: 'not-a-number' };

/** `input` as the code a cell is written as: words in `quote`, a number, a switch, a name, or code that parses alone. */
export function cellText(input: CellInput, quote: Quote): Result<string, CellProblem> {
  switch (input.kind) {
    case 'text':
      return ok(quoted(input.value, quote));
    case 'number':
      return Number.isFinite(input.value) ? ok(String(input.value)) : err({ code: 'not-a-number' });
    case 'switch':
      return ok(input.value ? 'true' : 'false');
    case 'reference':
      return IDENTIFIER.test(input.name) ? ok(input.name) : err({ code: 'invalid-name' });
    case 'code':
      return cellCode(input.text);
    default: {
      const exhaustive: never = input;
      return exhaustive;
    }
  }
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const expressionParser = parser.configure({ dialect: 'ts' });
const PREFIX = 'const value = ';

/**
 * `text` when it is one expression and nothing else, trimmed: `a, b` would write two items into the list, and a
 * half-typed `lorem.replace(` would break the page, so each is refused with its reason before a byte is written.
 */
export function cellCode(text: string): Result<string, CellProblem> {
  const code = text.trim();
  if (code.length === 0) {
    return err({ code: 'empty-code' });
  }
  if (code.length > FRONTMATTER_MANAGER_LIMITS.frontmatterCharsMax - PREFIX.length) {
    return err({ code: 'invalid-code' });
  }
  const source = `${PREFIX}${code};`;
  const top = expressionParser.parse(source).topNode;
  const declaration = top.firstChild ?? undefined;
  const value = declaration?.getChild('Equals')?.nextSibling ?? undefined;
  if (declaration === undefined || value === undefined || declaration.nextSibling !== null) {
    return err({ code: 'invalid-code' });
  }
  if (value.from !== PREFIX.length || value.to !== PREFIX.length + code.length || holdsError(top)) {
    return err({ code: 'invalid-code' });
  }
  return ok(code);
}

// Whether the parse met anything it could not read. Iterative, bounded by the tree's own size.
function holdsError(top: SyntaxNode): boolean {
  let found = false;
  top.toTree().iterate({
    enter: (node) => {
      if (node.type.isError) {
        found = true;
      }
      return !found;
    },
  });
  return found;
}

/** The new text of the whole value after `edit`, or why there is nothing to write. */
export function recordsEdited(records: RecordsModel, place: ValueText, edit: RecordEdit): Result<string, RecordEditProblem> {
  const { list } = records;
  assert(list.span.from === place.from, 'The value text starts where the list does');
  if (list.span.to - list.span.from !== place.text.length) {
    return err({ code: 'stale' });
  }
  const changes = changesOf(records, place, edit);
  if (!changes.ok) {
    return changes;
  }
  if (changes.value.length === 0) {
    return err({ code: 'no-change' });
  }
  const local = changes.value.map((change) => ({ from: change.from - place.from, to: change.to - place.from, text: change.text }));
  const text = appliedChanges(place.text, local);
  return text === place.text ? err({ code: 'no-change' }) : ok(text);
}

// The file changes an edit makes, in ascending order.
function changesOf(records: RecordsModel, place: ValueText, edit: RecordEdit): Result<readonly TextChange[], RecordEditProblem> {
  const source = (span: { readonly from: number; readonly to: number }): string => place.text.slice(span.from - place.from, span.to - place.from);
  switch (edit.kind) {
    case 'cell': {
      const row = records.rows[edit.row];
      if (row === undefined) {
        return err({ code: 'no-row' });
      }
      const cell = cellOf(row, edit.key);
      if (cell !== undefined) {
        return ok(source(cell.value.span) === edit.text ? [] : [{ from: cell.value.span.from, to: cell.value.span.to, text: edit.text }]);
      }
      const column = records.columns.find((candidate) => candidate.key === edit.key);
      return ok([addedField(row, { key: keyText(edit.key, column?.keyQuote), text: edit.text })]);
    }
    case 'move': {
      if (edit.source < 0 || edit.source >= records.rows.length || edit.gap < 0 || edit.gap > records.rows.length) {
        return err({ code: 'no-row' });
      }
      const order = movedOrder(records.rows.length, edit.source, edit.gap);
      const changes: TextChange[] = [];
      for (const [slot, from] of order.entries()) {
        const target = records.rows[slot];
        const moving = records.rows[from];
        assert(target !== undefined, 'A slot of the move is a row');
        assert(moving !== undefined, 'The row a slot takes is in the list');
        if (from !== slot) {
          changes.push({ from: target.span.from, to: target.span.to, text: source(moving.span) });
        }
      }
      return ok(changes);
    }
    case 'remove': {
      if (records.rows[edit.row] === undefined) {
        return err({ code: 'no-row' });
      }
      return ok([removedRow(records.rows, edit.row)]);
    }
    case 'add': {
      const last = records.rows[records.rows.length - 1];
      assert(last !== undefined, 'A record list has a row');
      const row = newRowText(records);
      // A comma already after the last row takes the new one straight after it; the planner lays it out as the list is.
      return ok([
        records.list.trailingComma
          ? { from: records.list.span.to - 1, to: records.list.span.to - 1, text: `${row}` }
          : { from: last.span.to, to: last.span.to, text: `, ${row}` },
      ]);
    }
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

/** The order of the old rows after row `source` is dropped at `gap`: entry i is the old index now at i. */
export function movedOrder(count: number, source: number, gap: number): readonly number[] {
  assert(source >= 0, 'movedOrder: the source is a row');
  assert(source < count, 'movedOrder: the source is inside the list');
  assert(gap >= 0, 'movedOrder: the gap is inside the list');
  assert(gap <= count, 'movedOrder: the gap is at most after the last row');
  const order = Array.from({ length: count }, (_, index) => index).filter((index) => index !== source);
  const at = gap > source ? gap - 1 : gap;
  order.splice(at, 0, source);
  assert(order.length === count, 'movedOrder: every row is kept');
  return order;
}

/**
 * The code a new row starts as: every column, each with the value most rows hold the kind of: blank words in the
 * list's quote, 0, off, the name most rows read (`icon: featureFocus`), and blank words where the column is code.
 */
export function newRowText(records: RecordsModel): string {
  const fields = records.columns.map((column) => `${keyText(column.key, column.keyQuote)}: ${blankCell(column, records.quote)}`);
  return fields.length === 0 ? '{}' : `{ ${fields.join(', ')} }`;
}

function blankCell(column: RecordColumn, quote: Quote): string {
  switch (column.kind) {
    case 'text':
    case 'expression':
      return `${quote}${quote}`;
    case 'number':
      return '0';
    case 'switch':
      return 'false';
    case 'null':
      return 'null';
    case 'reference':
      return column.reference ?? `${quote}${quote}`;
    case 'list':
      return '[]';
    case 'object':
      return '{}';
    default: {
      const exhaustive: never = column.kind;
      return exhaustive;
    }
  }
}

function keyText(key: string, keyQuote: '"' | "'" | undefined): string {
  if (keyQuote === undefined && IDENTIFIER.test(key)) {
    return key;
  }
  return quoted(key, keyQuote ?? '"');
}

// `key: text` written after the row's last field, or between the braces of an empty row.
function addedField(row: RecordValue, field: { readonly key: string; readonly text: string }): TextChange {
  const last = row.fields[row.fields.length - 1];
  if (last === undefined) {
    return { from: row.span.from + 1, to: row.span.to - 1, text: ` ${field.key}: ${field.text} ` };
  }
  return { from: last.value.span.to, to: last.value.span.to, text: `, ${field.key}: ${field.text}` };
}

// The separator after the row goes with it; the last row takes the separator before it instead.
function removedRow(rows: readonly RecordValue[], index: number): TextChange {
  const row = rows[index];
  assert(row !== undefined, 'A removed row is in the list');
  const next = rows[index + 1];
  if (next !== undefined) {
    return { from: row.span.from, to: next.span.from, text: '' };
  }
  const previous = rows[index - 1];
  if (previous === undefined) {
    return { from: row.span.from, to: row.span.to, text: '' };
  }
  assert(previous.span.to <= row.span.from, 'Rows are in order');
  return { from: previous.span.to, to: row.span.to, text: '' };
}

function columnsOf(rows: readonly RecordValue[]): readonly RecordColumn[] {
  const keys: { readonly key: string; readonly keyQuote: '"' | "'" | undefined }[] = [];
  for (const row of rows) {
    for (const field of row.fields) {
      if (!keys.some((known) => known.key === field.key)) {
        keys.push({ key: field.key, keyQuote: field.keyQuote });
      }
    }
  }
  return keys.map(({ key, keyQuote }) => {
    const cells = rows.flatMap((row) => {
      const cell = cellOf(row, key);
      return cell === undefined ? [] : [cell.value];
    });
    assert(cells.length > 0, 'A column is a key some row writes');
    const kind = mostCommon(cells.map(cellKindOf));
    assert(kind !== undefined, 'A column with cells has a kind');
    const names = cells.flatMap((cell) => (cell.kind === 'reference' ? [cell.name] : []));
    return { key, keyQuote, kind, reference: mostCommon(names) };
  });
}

function quoteOf(rows: readonly RecordValue[]): Quote {
  const quotes = rows.flatMap((row) => row.fields.flatMap((field) => (field.value.kind === 'string' ? [field.value.quote] : [])));
  return mostCommon(quotes) ?? '"';
}

// The value that occurs most often; on a tie, the one that occurs first.
function mostCommon<T extends string>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: T | undefined;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}
