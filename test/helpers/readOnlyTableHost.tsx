// Goal: mount the CMS table (CmsTable.tsx) on a small in-memory source whose access the test chooses, and record
// every call that would change the source, so a read-only test can prove none is ever made.
// Method: a fixed three-row adapter with a text, a number, a switch and a choice column; every writing member pushes onto
// `calls`. The view store's IPC is absent, so the table opens with its default view, as on a first open.
import { createElement } from 'react';
import { ok } from '../../shared/core/result';
import { PreviewText } from '../../src/features/cms/table/CellParts';
import { CmsTable } from '../../src/features/cms/table/CmsTable';
import type { TableAccess, TableAdapter, TableColumn } from '../../src/features/cms/table/tableTypes';

export interface HostCalls {
  readonly calls: string[];
}

const ROWS = [
  { title: 'Anna', price: 1, live: true, tone: 'Moss' },
  { title: 'Ben', price: 2, live: false, tone: '' },
  { title: 'Zed', price: 3, live: true, tone: 'Clay' },
] as const;

function column(key: 'title' | 'price' | 'live' | 'tone', kind: TableColumn['kind']): TableColumn {
  return { key, label: key, icon: undefined, required: false, unique: false, widthPx: 120, align: 'start', kind, options: [] };
}

const COLUMNS = [column('title', 'text'), column('price', 'number'), column('live', 'boolean'), column('tone', 'choice')];

export function readOnlyTable(access: TableAccess, host: HostCalls) {
  const value = (row: number, key: string): string | number | boolean | undefined => {
    const item = ROWS[row];
    if (item === undefined) {
      return undefined;
    }
    return key === 'title' ? item.title : key === 'price' ? item.price : key === 'live' ? item.live : item.tone;
  };
  const adapter: TableAdapter = {
    projectPath: '/project',
    access,
    viewKey: 'local:team.csv',
    rows: ROWS.map((row, index) => ({ key: row.title, index, title: row.title })),
    columns: COLUMNS,
    titleColumn: 'title',
    cell: (row, col) => ({
      edit: col.key === 'live' ? 'toggle' : col.key === 'price' ? 'number' : col.key === 'tone' ? 'choice' : 'text',
      text: String(value(row, col.key)),
      pasteable: true,
      loading: false,
    }),
    renderPreview: (row, col) => (col.key === 'tone' ? createElement(PreviewText, { text: String(value(row, col.key)) }) : String(value(row, col.key))),
    valueOf: (row, col) => {
      const shown = value(row, col.key);
      return shown === undefined ? undefined : { kind: 'text', text: String(shown) };
    },
    choices: () => [],
    inlineText: (row, col) => String(value(row, col.key)),
    toggled: (row, col) => value(row, col.key) !== true,
    parse: (_row, _col, text) => ok(text),
    apply: (changes) => host.calls.push(`apply:${changes.length}`),
    editValue: (row, col) => value(row, col.key),
    renderEditor: () => undefined,
    checkValue: (_row, _col, edited) => ok(edited),
    commitEdit: () => host.calls.push('commitEdit'),
    bulkColumns: COLUMNS,
    renderBulkEditor: () => undefined,
    checkBulk: (_col, edited) => ok(edited),
    openItem: (row) => host.calls.push(`open:${row}`),
    addItem: () => host.calls.push('addItem'),
    onVisibleRows: undefined,
    onValuesWanted: undefined,
    readCount: undefined,
  };
  return createElement(CmsTable, { adapter, title: 'Team', lead: undefined, toggle: undefined });
}
