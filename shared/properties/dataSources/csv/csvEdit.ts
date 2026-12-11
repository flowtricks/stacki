// Changing a parsed table: cells, rows and columns, in one batch that is one undo step.
//
// Edits work on the records (the source text), not on a fresh serialization, so every line an
// edit does not touch is written back exactly as it was. Rows and columns are addressed by their
// index in the table as it stands when that edit runs: a batch is applied in order, each edit
// seeing the result of the ones before it.
//
// The result is parsed again before it is returned. That is the pair to the parser's checks
// (AGENTS.md §9): the text an edit produces must read back as the table the edit meant, within the
// same limits, or the edit fails with the parser's problem (a cell too long, a column too many).

import { assert } from '../../../core/assert';
import { err, ok, type Result } from '../../../core/result';
import { parseCsv } from './csvParse';
import { csvProblem } from './csvProblems';
import { isBlankRecord } from './csvTokenize';
import { CSV_LINE_ENDING_TEXT, type CsvDialect, type CsvField, type CsvProblem, type CsvRecord, type ParsedTable } from './csvTypes';
import { encodeCsvField, encodeCsvRecord, writeRecords } from './csvWrite';

export type CsvEdit =
  | { readonly kind: 'set-cell'; readonly row: number; readonly column: number; readonly value: string }
  | { readonly kind: 'insert-row'; readonly at: number; readonly values: readonly string[] }
  | { readonly kind: 'remove-row'; readonly row: number }
  | { readonly kind: 'move-row'; readonly from: number; readonly to: number }
  /** In a file without a header row the name is not written: columns there are named by place. */
  | { readonly kind: 'insert-column'; readonly at: number; readonly name: string; readonly fill: string }
  | { readonly kind: 'remove-column'; readonly column: number }
  | { readonly kind: 'rename-column'; readonly column: number; readonly name: string }
  | { readonly kind: 'move-column'; readonly from: number; readonly to: number };

type SlotRole = 'header' | 'row' | 'blank';

interface Slot {
  readonly role: SlotRole;
  readonly record: CsvRecord;
}

// The batch's state between edits. Each edit takes one and returns a new one; editCsv alone holds
// the current one, so the helpers below take values and return values.
interface Draft {
  readonly slots: readonly Slot[];
  readonly names: readonly string[];
}

export function editCsv(table: ParsedTable, edits: readonly CsvEdit[]): Result<ParsedTable, CsvProblem> {
  let draft: Draft = { slots: slotsOf(table), names: table.columns.map((column) => column.name) };
  // A run of cell writes or of row removals (a paste, a bulk delete) is applied in one pass, so a batch of any size
  // costs one walk of the table rather than one per edit. Each run takes at least one edit.
  for (let at = 0; at < edits.length;) {
    const run = runFrom(edits, at);
    const applied = applyRun(draft, run, table.dialect);
    if (!applied.ok) {
      return applied;
    }
    draft = applied.value;
    at += run.length;
  }
  const records = withTerminators(
    draft.slots.map((slot) => slot.record),
    table.dialect,
  );
  const rowCount = draft.slots.filter((slot) => slot.role === 'row').length;
  const reread = parseCsv(writeRecords(records, table.dialect), { delimiter: table.dialect.delimiter, header: table.dialect.header });
  if (!reread.ok) {
    return reread;
  }
  assert(reread.value.rows.length === rowCount, 'editCsv: the edited text reads back with the rows the edits made');
  if (table.dialect.header === 'first-row') {
    assert(reread.value.columns.length === draft.names.length, 'editCsv: the edited text reads back with the columns the edits made');
  }
  return reread;
}

function slotsOf(table: ParsedTable): readonly Slot[] {
  const slots = table.records.map((record, index): Slot => {
    if (index === table.headerRecord) {
      return { role: 'header', record };
    }
    return { role: isBlankRecord(record) ? 'blank' : 'row', record };
  });
  assert(slots.filter((slot) => slot.role === 'row').length === table.rows.length, 'slotsOf: one row slot per table row');
  return slots;
}

// The edit at `start` and, for a cell write or a row removal, those of its kind that follow it.
function runFrom(edits: readonly CsvEdit[], start: number): readonly [CsvEdit, ...CsvEdit[]] {
  const first = edits[start];
  assert(first !== undefined, 'runFrom: a run starts at an edit');
  if (first.kind !== 'set-cell' && first.kind !== 'remove-row') {
    return [first];
  }
  let end = start + 1;
  while (end < edits.length && edits[end]?.kind === first.kind) {
    end += 1;
  }
  return [first, ...edits.slice(start + 1, end)];
}

function applyRun(draft: Draft, run: readonly [CsvEdit, ...CsvEdit[]], dialect: CsvDialect): Result<Draft, CsvProblem> {
  const [first] = run;
  if (first.kind === 'set-cell') {
    return setCells(draft, run, dialect);
  }
  if (first.kind === 'remove-row') {
    return removeRows(draft, run);
  }
  return applyEdit(draft, first, dialect);
}

function applyEdit(draft: Draft, edit: Exclude<CsvEdit, { kind: 'set-cell' | 'remove-row' }>, dialect: CsvDialect): Result<Draft, CsvProblem> {
  switch (edit.kind) {
    case 'insert-row':
      return insertRow(draft, edit, dialect);
    case 'move-row':
      return moveRow(draft, edit);
    case 'insert-column':
      return insertColumn(draft, edit, dialect);
    case 'remove-column':
      return removeColumn(draft, edit, dialect);
    case 'rename-column':
      return renameColumn(draft, edit, dialect);
    case 'move-column':
      return moveColumn(draft, edit, dialect);
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

// The slot index of each data row, in order.
function rowSlots(slots: readonly Slot[]): readonly number[] {
  const indexes: number[] = [];
  slots.forEach((slot, index) => {
    if (slot.role === 'row') {
      indexes.push(index);
    }
  });
  return indexes;
}

const inRange = (index: number, count: number): boolean => Number.isSafeInteger(index) && index >= 0 && index < count;

// A copy of a list with `count` items at `start` replaced by `items`.
function spliced<T>(list: readonly T[], start: number, count: number, items: readonly T[]): readonly T[] {
  assert(start >= 0, 'spliced: the place is in the list');
  assert(start <= list.length, 'spliced: the place is in the list');
  return [...list.slice(0, start), ...items, ...list.slice(start + count)];
}

function setCells(draft: Draft, edits: readonly CsvEdit[], dialect: CsvDialect): Result<Draft, CsvProblem> {
  // Writing a cell moves no row, so where the rows are is found once for the whole run.
  const rows = rowSlots(draft.slots);
  const slots = [...draft.slots];
  for (const edit of edits) {
    assert(edit.kind === 'set-cell', 'setCells: a run of cell writes');
    const slotIndex = rows[edit.row];
    if (slotIndex === undefined) {
      return err(csvProblem('edit-row-missing', undefined));
    }
    if (!inRange(edit.column, draft.names.length)) {
      return err(csvProblem('edit-column-missing', undefined));
    }
    const slot = slots[slotIndex];
    assert(slot !== undefined, 'setCells: the row exists');
    const fields = spliced(padded(slot.record.fields, edit.column + 1, dialect), edit.column, 1, [newField(edit.value, dialect)]);
    slots[slotIndex] = withRecordFields(slot, fields);
  }
  return ok({ ...draft, slots });
}

function insertRow(draft: Draft, edit: Extract<CsvEdit, { kind: 'insert-row' }>, dialect: CsvDialect): Result<Draft, CsvProblem> {
  const rows = rowSlots(draft.slots);
  if (!Number.isSafeInteger(edit.at) || edit.at < 0 || edit.at > rows.length) {
    return err(csvProblem('edit-row-missing', undefined));
  }
  if (draft.names.length === 0 || edit.values.length !== draft.names.length) {
    return err(csvProblem('edit-cells-count', undefined));
  }
  const record: CsvRecord = { fields: encodeCsvRecord(edit.values, dialect), terminator: '', line: 0 };
  const slot: Slot = { role: 'row', record };
  const slots = spliced(draft.slots, rowPlace(draft.slots, edit.at), 0, [slot]);
  assert(rowSlots(slots).length === rows.length + 1, 'insertRow: one more row');
  return ok({ ...draft, slots });
}

// Where a row inserted at data position `at` goes among the slots: before the row now there, or
// after the last row (else the header, else the top).
function rowPlace(slots: readonly Slot[], at: number): number {
  const rows = rowSlots(slots);
  const before = rows[at];
  if (before !== undefined) {
    return before;
  }
  const last = rows.at(-1);
  if (last !== undefined) {
    return last + 1;
  }
  const header = slots.findIndex((slot) => slot.role === 'header');
  return header === -1 ? 0 : header + 1;
}

function removeRows(draft: Draft, edits: readonly CsvEdit[]): Result<Draft, CsvProblem> {
  // Each removal names a row among those left by the ones before it.
  const left = [...rowSlots(draft.slots)];
  const removed = new Set<number>();
  for (const edit of edits) {
    assert(edit.kind === 'remove-row', 'removeRows: a run of row removals');
    const slotIndex = left[edit.row];
    if (slotIndex === undefined) {
      return err(csvProblem('edit-row-missing', undefined));
    }
    removed.add(slotIndex);
    left.splice(edit.row, 1);
  }
  const slots = draft.slots.filter((_, index) => !removed.has(index));
  assert(slots.length === draft.slots.length - edits.length, 'removeRows: one row fewer per removal');
  return ok({ ...draft, slots });
}

function moveRow(draft: Draft, edit: Extract<CsvEdit, { kind: 'move-row' }>): Result<Draft, CsvProblem> {
  const rows = rowSlots(draft.slots);
  const from = rows[edit.from];
  if (from === undefined || !inRange(edit.to, rows.length)) {
    return err(csvProblem('edit-row-missing', undefined));
  }
  const moved = draft.slots[from];
  assert(moved !== undefined, 'moveRow: the row exists');
  const without = spliced(draft.slots, from, 1, []);
  const slots = spliced(without, rowPlace(without, edit.to), 0, [moved]);
  assert(rowSlots(slots).length === rows.length, 'moveRow: as many rows as before');
  return ok({ ...draft, slots });
}

function insertColumn(draft: Draft, edit: Extract<CsvEdit, { kind: 'insert-column' }>, dialect: CsvDialect): Result<Draft, CsvProblem> {
  if (!Number.isSafeInteger(edit.at) || edit.at < 0 || edit.at > draft.names.length) {
    return err(csvProblem('edit-column-missing', undefined));
  }
  // i18n-ignore: Column names are data keys, named by place in a file without a header row.
  const named = dialect.header === 'first-row' ? checkedName(draft.names, edit.name, undefined) : ok(`Column ${draft.names.length + 1}`);
  if (!named.ok) {
    return named;
  }
  const names = spliced(draft.names, edit.at, 0, [named.value]);
  if (dialect.header === 'first-row' && !draft.slots.some((slot) => slot.role === 'header')) {
    // An empty file with a header row to be: the first column makes the header.
    const header: CsvRecord = { fields: encodeCsvRecord([named.value], dialect), terminator: '', line: 0 };
    return ok({ slots: [{ role: 'header', record: header }, ...draft.slots], names });
  }
  const slots = draft.slots.map((slot): Slot => {
    if (slot.role === 'blank') {
      return slot;
    }
    const value = slot.role === 'header' ? named.value : edit.fill;
    return withRecordFields(slot, spliced(padded(slot.record.fields, edit.at, dialect), edit.at, 0, [newField(value, dialect)]));
  });
  return ok({ slots, names });
}

function removeColumn(draft: Draft, edit: Extract<CsvEdit, { kind: 'remove-column' }>, dialect: CsvDialect): Result<Draft, CsvProblem> {
  if (!inRange(edit.column, draft.names.length)) {
    return err(csvProblem('edit-column-missing', undefined));
  }
  if (draft.names.length === 1) {
    return err(csvProblem('edit-last-column', undefined));
  }
  const slots = draft.slots.map((slot): Slot => {
    if (slot.role === 'blank') {
      return slot;
    }
    if (slot.record.fields.length <= edit.column) {
      return slot; // A short row has no cell there.
    }
    const fields = spliced(slot.record.fields, edit.column, 1, []);
    return withRecordFields(slot, fields.length === 0 ? [blankField(dialect)] : fields);
  });
  return ok({ slots, names: spliced(draft.names, edit.column, 1, []) });
}

function renameColumn(draft: Draft, edit: Extract<CsvEdit, { kind: 'rename-column' }>, dialect: CsvDialect): Result<Draft, CsvProblem> {
  const header = draft.slots.findIndex((slot) => slot.role === 'header');
  if (header === -1) {
    return err(csvProblem('edit-no-header', undefined));
  }
  if (!inRange(edit.column, draft.names.length)) {
    return err(csvProblem('edit-column-missing', undefined));
  }
  const named = checkedName(draft.names, edit.name, edit.column);
  if (!named.ok) {
    return named;
  }
  const fields = spliced(padded(fieldsAt(draft, header), edit.column + 1, dialect), edit.column, 1, [newField(named.value, dialect)]);
  return ok({ slots: withFields(draft.slots, header, fields), names: spliced(draft.names, edit.column, 1, [named.value]) });
}

function moveColumn(draft: Draft, edit: Extract<CsvEdit, { kind: 'move-column' }>, dialect: CsvDialect): Result<Draft, CsvProblem> {
  if (!inRange(edit.from, draft.names.length) || !inRange(edit.to, draft.names.length)) {
    return err(csvProblem('edit-column-missing', undefined));
  }
  const reach = Math.max(edit.from, edit.to) + 1;
  const slots = draft.slots.map((slot): Slot => {
    if (slot.role === 'blank') {
      return slot;
    }
    return withRecordFields(slot, moved(padded(slot.record.fields, reach, dialect), edit.from, edit.to));
  });
  return ok({ slots, names: moved(draft.names, edit.from, edit.to) });
}

// A copy of a list with the item at `from` moved to `to`.
function moved<T>(list: readonly T[], from: number, to: number): readonly T[] {
  const item = list[from];
  assert(item !== undefined, 'moved: the item exists');
  const result = spliced(spliced(list, from, 1, []), to, 0, [item]);
  assert(result.length === list.length, 'moved: nothing gained or lost');
  return result;
}

// A trimmed, non-empty name no other column has. `own` is the column being renamed, if any.
function checkedName(names: readonly string[], wanted: string, own: number | undefined): Result<string, CsvProblem> {
  const name = wanted.trim();
  if (name === '') {
    return err(csvProblem('edit-column-name-empty', undefined));
  }
  const taken = names.findIndex((existing, index) => existing === name && index !== own);
  if (taken !== -1) {
    return err(csvProblem('edit-column-name-taken', undefined));
  }
  return ok(name);
}

function fieldsAt(draft: Draft, slotIndex: number): readonly CsvField[] {
  const slot = draft.slots[slotIndex];
  assert(slot !== undefined, 'fieldsAt: the slot exists');
  return slot.record.fields;
}

function newField(value: string, dialect: CsvDialect): CsvField {
  const raw = encodeCsvField(value, dialect);
  return { value, raw, quoted: raw.startsWith('"') };
}

// The fields, with empty cells added until there are at least `count`.
function padded(fields: readonly CsvField[], count: number, dialect: CsvDialect): readonly CsvField[] {
  const missing = Math.max(0, count - fields.length);
  return [...fields, ...Array.from({ length: missing }, () => blankField(dialect))];
}

function blankField(dialect: CsvDialect): CsvField {
  return newField('', dialect);
}

function withFields(slots: readonly Slot[], slotIndex: number, fields: readonly CsvField[]): readonly Slot[] {
  const slot = slots[slotIndex];
  assert(slot !== undefined, 'withFields: the slot exists');
  return spliced(slots, slotIndex, 1, [withRecordFields(slot, fields)]);
}

// The slot with new fields; a lone empty cell is written `""` so the row stays a row.
function withRecordFields(slot: Slot, fields: readonly CsvField[]): Slot {
  assert(fields.length > 0, 'withRecordFields: a record keeps at least one field');
  const only = fields[0];
  const kept = fields.length === 1 && only !== undefined && only.raw === '' ? [{ value: '', raw: '""', quoted: true }] : fields;
  return { role: slot.role, record: { ...slot.record, fields: kept } };
}

// Every record but the last ends with a line break; the last keeps the file's habit. A record
// that already had a line break keeps its own (a CRLF file with one LF line stays so).
function withTerminators(records: readonly CsvRecord[], dialect: CsvDialect): readonly CsvRecord[] {
  const ending = CSV_LINE_ENDING_TEXT[dialect.lineEnding];
  return records.map((record, index) => {
    if (index < records.length - 1) {
      return record.terminator === '' ? { ...record, terminator: ending } : record;
    }
    if (dialect.trailingNewline === 'absent') {
      return { ...record, terminator: '' };
    }
    return record.terminator === '' ? { ...record, terminator: ending } : record;
  });
}
