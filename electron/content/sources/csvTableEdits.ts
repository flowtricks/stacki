// One gesture on a CSV source's table (a cell, a paste, a new or removed row, a moved row, a column added, renamed,
// moved or removed) as the file changes it makes: codec edits on the CSV, which rewrite only the cells and lines they
// touch (csvEdit.ts), and for a column the content config's schema field beside it (csvConfigPatch.ts). The result is
// one step (sourceSteps.ts): both files or neither, one undo.
//
// Rules held here, each refused in plain words rather than written:
//   - every row keeps a page address: none empty, none repeated (Astro would keep only one), and an address typed
//     here is already one (lower-case words joined by dashes), so what the cell says is the page's address;
//   - the page address column is neither removed nor left without a value;
//   - a column change never changes another column's field key (two names that make the same key would);
//   - values are written as typed: a cell that looks like a formula is the site's data and stays so.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { cellText, CSV_FIELD_TYPES, type CsvFieldType } from '../../../shared/properties/cmsSources/csvFields';
import type { CellInput, CsvGesture } from '../../../shared/properties/cmsSources/csvSourceContract';
import { editCsv, type CsvEdit } from '../../../shared/properties/dataSources/csv/csvEdit';
import { csvEntries } from '../../../shared/properties/dataSources/csv/csvEntries';
import { csvFieldKeys, csvSlugOf } from '../../../shared/properties/dataSources/csv/csvFieldKeys';
import { csvProblem } from '../../../shared/properties/dataSources/csv/csvProblems';
import type { CsvProblem, ParsedTable } from '../../../shared/properties/dataSources/csv/csvTypes';
import { writeCsv } from '../../../shared/properties/dataSources/csv/csvWrite';
import { addSchemaField, removeSchemaField, renameIdColumn, renameSchemaField, type ConfigRefusal } from './csvConfigPatch';
import type { CsvSourceOptions, ReadTable } from './csvTable';

/** Why a gesture is not written. `csv`: the codec's own problem, with its sentence and place. */
export type GestureProblem =
  | { readonly kind: 'csv'; readonly problem: CsvProblem }
  | { readonly kind: 'address-unsafe'; readonly value: string; readonly suggestion: string }
  | { readonly kind: 'address-column' }
  | { readonly kind: 'keys-change' }
  | { readonly kind: 'row-gone' }
  | { readonly kind: 'field-gone' }
  | { readonly kind: 'config'; readonly refusal: ConfigRefusal };

/** What the gesture writes: the CSV's new text, the config's when a column changed, and an added row's id. */
export interface GestureResult {
  readonly csv: string;
  readonly config: string | undefined;
  readonly addedRow: string | undefined;
}

/** Where the gesture lands: the table as read, the source's options, and how rows are named. */
export interface GestureTarget {
  readonly read: ReadTable;
  readonly options: CsvSourceOptions;
  readonly collection: string;
  /** The document id the panel names a row by, for an entry id (astroRemoteService.ts documentId). */
  readonly documentId: (entryId: string) => string;
  /** The config's text and path, for a column gesture. */
  readonly config: { readonly text: string; readonly path: string } | undefined;
}

export function planGesture(target: GestureTarget, gesture: CsvGesture): Result<GestureResult, GestureProblem> {
  const rows = rowIndexes(target);
  if (!rows.ok) {
    return rows;
  }
  switch (gesture.kind) {
    case 'cells':
      return rowGesture(target, cellEdits(target, rows.value, gesture.cells), undefined);
    case 'add-row':
      return addRow(target, gesture.values);
    case 'remove-rows':
      return rowGesture(target, removals(rows.value, gesture.rows), undefined);
    case 'move-row':
      return rowGesture(target, moveEdit(rows.value, gesture.row, gesture.before), undefined);
    case 'add-column':
    case 'rename-column':
    case 'remove-column':
    case 'move-column':
      return columnGesture(target, gesture);
    default: {
      const exhaustive: never = gesture;
      return exhaustive;
    }
  }
}

// Each row's place by the document id the panel knows it by.
function rowIndexes(target: GestureTarget): Result<ReadonlyMap<string, number>, GestureProblem> {
  const entries = csvEntries(target.read.table, target.options.idColumn);
  if (!entries.ok) {
    return err({ kind: 'csv', problem: entries.error });
  }
  const indexes = new Map(entries.value.map((entry, row) => [target.documentId(entry.id), row]));
  assert(indexes.size === target.read.table.rows.length, 'Every row has its own document id');
  return ok(indexes);
}

function columnOf(target: GestureTarget, field: string): number | undefined {
  const index = target.read.keys.indexOf(field);
  return index === -1 ? undefined : index;
}

function idIndex(target: GestureTarget): number {
  const index = target.read.table.columns.findIndex((column) => column.name === target.options.idColumn);
  assert(index !== -1, 'A readable source has its address column');
  return index;
}

function cellEdits(
  target: GestureTarget,
  rows: ReadonlyMap<string, number>,
  cells: Extract<CsvGesture, { kind: 'cells' }>['cells'],
): Result<readonly CsvEdit[], GestureProblem> {
  const edits: CsvEdit[] = [];
  const address = idIndex(target);
  for (const cell of cells) {
    const row = rows.get(cell.row);
    if (row === undefined) {
      return err({ kind: 'row-gone' });
    }
    const column = columnOf(target, cell.field);
    if (column === undefined) {
      return err({ kind: 'field-gone' });
    }
    const previous = target.read.table.rows[row]?.cells[column] ?? '';
    const value = written(cell.value, previous);
    if (!value.ok) {
      return value;
    }
    // An emptied address is the build's own problem, said with its line by the check after the edit.
    if (column === address && value.value !== previous && value.value !== '') {
      const safe = safeAddress(value.value);
      if (!safe.ok) {
        return safe;
      }
    }
    if (value.value !== previous) {
      edits.push({ kind: 'set-cell', row, column, value: value.value });
    }
  }
  return ok(edits);
}

function written(value: CellInput, previous: string): Result<string, GestureProblem> {
  try {
    return ok(cellText(value, previous));
  } catch {
    return err({ kind: 'field-gone' });
  }
}

// A typed address must already be what the page's address will be, so the cell and the address agree.
function safeAddress(value: string): Result<string, GestureProblem> {
  const slug = csvSlugOf(value);
  if (slug === '' || slug !== value) {
    return err({ kind: 'address-unsafe', value, suggestion: slug });
  }
  return ok(value);
}

function removals(rows: ReadonlyMap<string, number>, ids: readonly string[]): Result<readonly CsvEdit[], GestureProblem> {
  const indexes: number[] = [];
  for (const id of ids) {
    const row = rows.get(id);
    if (row === undefined) {
      return err({ kind: 'row-gone' });
    }
    indexes.push(row);
  }
  // From the last row up, so each removal's place still holds.
  const ordered = [...new Set(indexes)].sort((left, right) => right - left);
  return ok(ordered.map((row): CsvEdit => ({ kind: 'remove-row', row })));
}

function moveEdit(rows: ReadonlyMap<string, number>, id: string, before: string | undefined): Result<readonly CsvEdit[], GestureProblem> {
  const from = rows.get(id);
  if (from === undefined) {
    return err({ kind: 'row-gone' });
  }
  const target = before === undefined ? rows.size : rows.get(before);
  if (target === undefined) {
    return err({ kind: 'row-gone' });
  }
  // `to` is a place among the rows once the moved one is out: before `before`, or last.
  const to = Math.min(target > from ? target - 1 : target, rows.size - 1);
  return ok(to === from ? [] : [{ kind: 'move-row', from, to }]);
}

function rowGesture(
  target: GestureTarget,
  edits: Result<readonly CsvEdit[], GestureProblem>,
  addedRow: string | undefined,
): Result<GestureResult, GestureProblem> {
  if (!edits.ok) {
    return edits;
  }
  const edited = editCsv(target.read.table, edits.value);
  if (!edited.ok) {
    return err({ kind: 'csv', problem: edited.error });
  }
  const checked = addressesHold(edited.value, target.options.idColumn);
  if (!checked.ok) {
    return checked;
  }
  return ok({ csv: edits.value.length === 0 ? target.read.text : writeCsv(edited.value), config: undefined, addedRow });
}

// The pair to the parser's own check: what the edit made must still give every row its own page address.
function addressesHold(table: ParsedTable, idColumn: string): Result<void, GestureProblem> {
  const entries = csvEntries(table, idColumn);
  return entries.ok ? ok(undefined) : err({ kind: 'csv', problem: entries.error });
}

// A new row at the end: the address a free `untitled` slug, a title or name column "Untitled", the rest as given.
function addRow(target: GestureTarget, values: Extract<CsvGesture, { kind: 'add-row' }>['values']): Result<GestureResult, GestureProblem> {
  const { table } = target.read;
  const cells = table.columns.map(() => '');
  for (const each of values) {
    const column = columnOf(target, each.field);
    if (column === undefined) {
      return err({ kind: 'field-gone' });
    }
    const value = written(each.value, '');
    if (!value.ok) {
      return value;
    }
    cells[column] = value.value;
  }
  const address = idIndex(target);
  const taken = new Set(table.rows.map((row) => csvSlugOf(row.cells[address] ?? '')));
  const given = cells[address] ?? '';
  if (given === '') {
    cells[address] = freeAddress(taken);
  } else {
    const safe = safeAddress(given);
    if (!safe.ok) {
      return safe;
    }
  }
  const named = ['title', 'name'].map((key) => target.read.keys.indexOf(key)).find((index) => index !== -1 && index !== address);
  if (named !== undefined && cells[named] === '') {
    // i18n-ignore: Data written to the person's file, as a new JSON record's title is.
    cells[named] = 'Untitled';
  }
  const id = cells[address] ?? '';
  assert(id !== '', 'A new row has a page address');
  return rowGesture(target, ok([{ kind: 'insert-row', at: table.rows.length, values: cells }]), id);
}

function freeAddress(taken: ReadonlySet<string>): string {
  // One more try than there are rows: one of them is free.
  for (let index = 1; index <= taken.size + 1; index += 1) {
    // i18n-ignore: A page address written to the person's file.
    const address = index === 1 ? 'untitled' : `untitled-${index}`;
    if (!taken.has(address)) {
      return address;
    }
  }
  assert(false, 'freeAddress: a finite table cannot take every address');
}

// --- columns -----------------------------------------------------------------------------------

type ColumnGesture = Extract<CsvGesture, { kind: 'add-column' | 'rename-column' | 'remove-column' | 'move-column' }>;

function columnGesture(target: GestureTarget, gesture: ColumnGesture): Result<GestureResult, GestureProblem> {
  if (target.read.table.dialect.header === 'none') {
    return err({ kind: 'csv', problem: csvProblem('edit-no-header', undefined) });
  }
  const config = target.config;
  if (config === undefined) {
    return err({ kind: 'config', refusal: 'config-code' });
  }
  const planned = columnEdit(target, gesture);
  if (!planned.ok) {
    return planned;
  }
  const edited = editCsv(target.read.table, [planned.value.edit]);
  if (!edited.ok) {
    return err({ kind: 'csv', problem: edited.error });
  }
  const names = edited.value.columns.map((column) => column.name);
  const keys = csvFieldKeys(names);
  if (!keysKept(target.read.keys, keys, planned.value)) {
    return err({ kind: 'keys-change' });
  }
  const idColumn = planned.value.idColumn ?? target.options.idColumn;
  const checked = addressesHold(edited.value, idColumn);
  if (!checked.ok) {
    return checked;
  }
  const schema = planned.value.schema(config.text, config.path, keys);
  if (!schema.ok) {
    return err({ kind: 'config', refusal: schema.error });
  }
  return ok({ csv: writeCsv(edited.value), config: schema.value, addedRow: undefined });
}

interface ColumnPlan {
  readonly edit: CsvEdit;
  /** For each column before the edit, its place after it (undefined: removed), to check no other key changes. */
  readonly kept: readonly (number | undefined)[];
  /** The column whose name the gesture changes: its own key may follow its new name. */
  readonly renamed: number | undefined;
  /** The address column's new name, when the gesture renames it. */
  readonly idColumn: string | undefined;
  readonly schema: (text: string, path: string, keys: readonly string[]) => Result<string, ConfigRefusal>;
}

function columnEdit(target: GestureTarget, gesture: ColumnGesture): Result<ColumnPlan, GestureProblem> {
  const count = target.read.table.columns.length;
  const places = Array.from({ length: count }, (_, index) => index);
  if (gesture.kind === 'add-column') {
    const beside = gesture.beside === undefined ? undefined : columnOf(target, gesture.beside.field);
    if (gesture.beside !== undefined && beside === undefined) {
      return err({ kind: 'field-gone' });
    }
    const at = beside === undefined ? count : gesture.beside?.side === 'left' ? beside : beside + 1;
    const type: CsvFieldType = CSV_FIELD_TYPES.includes(gesture.type) ? gesture.type : 'text';
    return ok({
      edit: { kind: 'insert-column', at, name: gesture.name, fill: '' },
      kept: places.map((index) => (index < at ? index : index + 1)),
      renamed: undefined,
      idColumn: undefined,
      schema: (text, path, keys) => {
        const key = keys[at];
        assert(key !== undefined, 'An added column has a field key');
        return addSchemaField(text, path, target.collection, { key, type, optional: true });
      },
    });
  }
  const column = columnOf(target, gesture.field);
  if (column === undefined) {
    return err({ kind: 'field-gone' });
  }
  const isAddress = column === idIndex(target);
  switch (gesture.kind) {
    case 'rename-column':
      return ok({
        edit: { kind: 'rename-column', column, name: gesture.name },
        kept: places,
        renamed: column,
        idColumn: isAddress ? gesture.name.trim() : undefined,
        schema: (text, _path, keys) => {
          const to = keys[column];
          assert(to !== undefined, 'A renamed column keeps a field key');
          const renamed = renameSchemaField(text, target.collection, gesture.field, to);
          return renamed.ok && isAddress ? renameIdColumn(renamed.value, target.collection, target.options.idColumn, gesture.name.trim()) : renamed;
        },
      });
    case 'remove-column':
      if (isAddress) {
        return err({ kind: 'address-column' });
      }
      return ok({
        edit: { kind: 'remove-column', column },
        kept: places.map((index) => (index < column ? index : index === column ? undefined : index - 1)),
        renamed: undefined,
        idColumn: undefined,
        schema: (text) => removeSchemaField(text, target.collection, gesture.field),
      });
    case 'move-column': {
      const to = gesture.direction === 'left' ? column - 1 : column + 1;
      if (to < 0 || to >= count) {
        return err({ kind: 'csv', problem: csvProblem('edit-column-missing', undefined) });
      }
      const order = places.filter((index) => index !== column);
      order.splice(to, 0, column);
      return ok({
        edit: { kind: 'move-column', from: column, to },
        kept: places.map((index) => order.indexOf(index)),
        renamed: undefined,
        idColumn: undefined,
        // The schema lists fields by name, not by place: moving a column leaves it as it is.
        schema: (text) => ok(text),
      });
    }
    default: {
      const exhaustive: never = gesture;
      return exhaustive;
    }
  }
}

// Every column the gesture did not name keeps its key; a renamed column's own key may change with its name.
function keysKept(before: readonly string[], after: readonly string[], plan: Pick<ColumnPlan, 'kept' | 'renamed'>): boolean {
  return before.every((key, index) => {
    const place = plan.kept[index];
    return place === undefined || index === plan.renamed || after[place] === key;
  });
}
