// Goal: mount the CMS table (CmsTable.tsx) on a large in-memory collection whose long-text column holds markup, drawn
// either the way the table drew it before formatted cells (the words alone, PreviewText over plainText) or the way it
// draws it now (LocalPreview, which renders the markup through RichPreview), so a test can time the two in one run.
// Method: an adapter that writes nothing (every change is dropped) with a title, a long-text body and a plain note column. Every
// fourth body is plain words, so a column mixes both looks as a real one does.
import { createElement } from 'react';
import { ok } from '../../shared/core/result';
import { CmsTable } from '../../src/features/cms/table/CmsTable';
import { plainText, PreviewText } from '../../src/features/cms/table/CellParts';
import { LocalPreview } from '../../src/features/cms/table/local/LocalPreview';
import type { TableAdapter, TableColumn } from '../../src/features/cms/table/tableTypes';

export type RichTableLook = 'plain' | 'rich';

type Key = 'title' | 'body' | 'note';

function column(key: Key, kind: TableColumn['kind'], widthPx: number): TableColumn {
  return { key, label: key, icon: undefined, required: false, unique: false, widthPx, align: 'start', kind, options: [] };
}

const COLUMNS = [column('title', 'text', 140), column('body', 'text', 320), column('note', 'text', 200)];

/** The body of row `index`: markup with every mark the preview draws, or plain words on every fourth row. */
export function bodyOf(index: number): string {
  if (index % 4 === 3) {
    return `Plain words for row ${index + 1}, with no markup at all.`;
  }
  return `<p>Row ${index + 1} is <em>proper</em>, <strong>bold</strong>, <a href="https://example.com/${index}">linked</a> and <code>coded</code><br>then a second line with <Badge label="x" /> after it.</p>`;
}

export function richTable(look: RichTableLook, count: number) {
  const rows = Array.from({ length: count }, (_, index) => ({ key: `row-${index}`, index, title: `Row ${index + 1}` }));
  const value = (row: number, key: string): string => {
    switch (key) {
      case 'title':
        return `Row ${row + 1}`;
      case 'body':
        return bodyOf(row);
      default:
        return `Note ${row + 1}`;
    }
  };
  const context = { files: new Map(), folder: '' };
  const adapter: TableAdapter = {
    projectPath: '/project',
    access: { kind: 'edit' },
    viewKey: `local:rich-${look}.json`,
    rows,
    columns: COLUMNS,
    titleColumn: 'title',
    cell: (row, col) => ({ edit: 'text', text: value(row, col.key), pasteable: true, loading: false }),
    renderPreview: (row, col) => {
      const text = value(row, col.key);
      if (col.key !== 'body') {
        return createElement(PreviewText, { text });
      }
      return look === 'rich' ? createElement(LocalPreview, { type: 'longtext', value: text, context }) : createElement(PreviewText, { text: plainText(text) });
    },
    valueOf: (row, col) => ({ kind: 'text', text: value(row, col.key) }),
    choices: () => [],
    inlineText: (row, col) => value(row, col.key),
    toggled: () => undefined,
    parse: (_row, _col, text) => ok(text),
    apply: () => undefined,
    editValue: (row, col) => value(row, col.key),
    renderEditor: () => undefined,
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
  return createElement(CmsTable, { adapter, title: 'Rich', lead: undefined, toggle: undefined });
}
