// Goal: mount the CMS table (CmsTable.tsx) on a small collection shaped like a real content collection (the owner's
// Clinics: a required name, tagline and summary, an alt text, a switch, a choice and a few more columns than fit), so
// a browser probe can measure the table as drawn: header alignment, the cell editors' boxes and focus rings, and
// sideways scrolling past the pinned title column.
// Method: an in-memory adapter that keeps edits in place (so an editor can open and close) and records nothing else.
// `empty` mounts the same collection with no rows, for the empty state.
import { createElement } from 'react';
import { ok } from '../../shared/core/result';
import { PreviewText, SwitchCell } from '../../src/features/cms/table/CellParts';
import { CmsTable } from '../../src/features/cms/table/CmsTable';
import type { CellState, TableAdapter, TableColumn } from '../../src/features/cms/table/tableTypes';
import { CmsIcon, VariableTextSizeIcon } from '../../src/ui/Icons';

type Key = 'name' | 'tagline' | 'summary' | 'alt' | 'show' | 'kind' | 'city' | 'phone' | 'notes';

const ROWS = [
  [
    'Fernlow East',
    'Our first home, in a 1940s bungalow on the east side',
    'Walk-in care six days a week.',
    'Front door',
    true,
    'Family',
    'Austin',
    '512 555 0101',
    'Parking at the back.',
  ],
  ['Mueller', 'A sage-green cottage with a garden waiting room', 'Family medicine and vaccines for every age.', '', true, 'Pediatric', 'Austin', '', ''],
  ['Round Rock', 'Our fourth home, opening this spring beside the library', '', '', false, '', 'Round Rock', '', ''],
  [
    'South Lamar',
    'Late nights and same-day care.',
    'Open until midnight, with x-ray on site and a pharmacy next door.',
    'Sign',
    true,
    'Urgent',
    'Austin',
    '512 555 0199',
    '',
  ],
] as const;
const KEYS: readonly Key[] = ['name', 'tagline', 'summary', 'alt', 'show', 'kind', 'city', 'phone', 'notes'];

function column(key: Key, kind: TableColumn['kind'], widthPx: number, flags: { readonly required?: boolean } = {}): TableColumn {
  const required = flags.required === true;
  const label = key === 'alt' ? 'Image alt' : key[0]?.toUpperCase() + key.slice(1);
  return { key, label, icon: createElement(VariableTextSizeIcon, { size: 12 }), required, unique: false, widthPx, align: 'start', kind, options: [] };
}

const COLUMNS: readonly TableColumn[] = [
  column('name', 'text', 200, { required: true }),
  column('tagline', 'text', 200, { required: true }),
  column('summary', 'text', 240, { required: true }),
  column('alt', 'text', 180),
  column('show', 'boolean', 110),
  column('kind', 'choice', 160),
  column('city', 'text', 170),
  column('phone', 'text', 170),
  column('notes', 'text', 230),
];

export function clinicsTable(how: { readonly empty: boolean }) {
  const values: readonly (readonly (string | boolean)[])[] = ROWS;
  const rows = how.empty ? [] : values.map((row, index) => ({ key: `clinic-${index}`, index, title: String(row[0]) }));
  const value = (row: number, key: string): string | boolean => values[row]?.[KEYS.findIndex((known) => known === key)] ?? '';
  const editOf = (key: string): CellState['edit'] => (key === 'summary' ? 'longtext' : key === 'show' ? 'toggle' : key === 'kind' ? 'choice' : 'text');
  const adapter: TableAdapter = {
    projectPath: '/project',
    access: { kind: 'edit' },
    viewKey: `local:clinics-${how.empty ? 'empty' : 'full'}.json`,
    rows,
    columns: COLUMNS,
    titleColumn: 'name',
    cell: (row, col) => ({ edit: editOf(col.key), text: String(value(row, col.key)), pasteable: true, loading: false }),
    renderPreview: (row, col) => {
      const shown = value(row, col.key);
      return typeof shown === 'boolean' ? createElement(SwitchCell, { on: shown }) : createElement(PreviewText, { text: shown });
    },
    valueOf: (row, col) => ({ kind: 'text', text: String(value(row, col.key)) }),
    choices: () => [
      { value: 'Family', label: 'Family' },
      { value: 'Pediatric', label: 'Pediatric' },
      { value: 'Urgent', label: 'Urgent' },
    ],
    inlineText: (row, col) => String(value(row, col.key)),
    toggled: (row, col) => value(row, col.key) !== true,
    parse: (_row, _col, text) => ok(text),
    apply: () => undefined,
    editValue: (row, col) => value(row, col.key),
    renderEditor: () => createElement('div', { className: 'clinics-editor' }, createElement(CmsIcon, { size: 12 })),
    checkValue: (_row, _col, edited) => ok(edited),
    commitEdit: () => undefined,
    bulkColumns: COLUMNS,
    renderBulkEditor: () => undefined,
    checkBulk: (_col, edited) => ok(edited),
    openItem: () => undefined,
    addItem: () => undefined,
    onVisibleRows: undefined,
    onValuesWanted: undefined,
    readCount: undefined,
  };
  return createElement(CmsTable, { adapter, title: 'Clinics', lead: undefined, toggle: undefined });
}
