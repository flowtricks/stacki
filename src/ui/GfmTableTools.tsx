// A Markdown body's table tools in the rich text editor: the toolbar's size picker that inserts a table, and the menu
// on the corner of the table the caret is in, which adds, removes and aligns its rows and columns. Each edit replaces
// the table whole as one step of the editor's history (gfmTables.ts builds it), so ⌘Z takes it back at once.
import { useState } from 'react';
import { assert } from '../../shared/core/assert';
import { richHistoryOf } from '../../shared/page/richBlockDom';
import type { MessageKey } from '../lib/i18n/localeContext';
import { useTranslate } from '../lib/i18n/useTranslate';
import { GFM_TABLE_ACTIONS, GFM_TABLE_LIMITS, columnAlign, gfmEditedTable, gridPlace, newGfmTable, type GfmTableAction } from './gfmTables';
import type { TableCaret } from './HtmlTableMenu';
import { MoreIcon } from './Icons';
import Menu, { type MenuEntry } from './Menu';
import type { TableAlign } from './markdownTables';
import { insertBlock } from './richTextCommands';
import TipAnchor from './TipAnchor';

const LABELS = {
  rowAbove: 'ui.gfmTable.rowAbove',
  rowBelow: 'ui.gfmTable.rowBelow',
  deleteRow: 'ui.gfmTable.deleteRow',
  columnBefore: 'ui.gfmTable.columnBefore',
  columnAfter: 'ui.gfmTable.columnAfter',
  deleteColumn: 'ui.gfmTable.deleteColumn',
  alignLeft: 'ui.gfmTable.alignLeft',
  alignCenter: 'ui.gfmTable.alignCenter',
  alignRight: 'ui.gfmTable.alignRight',
  alignNone: 'ui.gfmTable.alignNone',
} as const satisfies Record<GfmTableAction, MessageKey>;

// Groups in the menu: rows, columns, alignment.
const GROUP_ENDS: ReadonlySet<GfmTableAction> = new Set(['deleteRow', 'deleteColumn']);

// The alignment an action sets, for the check beside the column's own; undefined for an action that sets none.
function alignmentOf(action: GfmTableAction): { readonly align: TableAlign } | undefined {
  switch (action) {
    case 'alignLeft':
      return { align: 'left' };
    case 'alignCenter':
      return { align: 'center' };
    case 'alignRight':
      return { align: 'right' };
    case 'alignNone':
      return { align: undefined };
    case 'rowAbove':
    case 'rowBelow':
    case 'deleteRow':
    case 'columnBefore':
    case 'columnAfter':
    case 'deleteColumn':
      return undefined;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/** Inserts a new table of `rows` × `columns` at the caret, with the caret in its first header cell. */
export function insertGfmTable(host: HTMLElement, rows: number, columns: number): void {
  const table = newGfmTable(host.ownerDocument, rows, columns);
  insertBlock(host, table);
  const first = table.rows[0]?.cells[0];
  if (first !== undefined) {
    host.ownerDocument.getSelection()?.collapse(first, 0);
  }
  assert(host.contains(table), 'insertGfmTable: the table is in the text');
}

/** Carries out `action` on the table `cell` is in, as one step of the editor's history. */
export function performGfmTableAction(host: HTMLElement, cell: HTMLTableCellElement, action: GfmTableAction): void {
  const table = cell.closest('table');
  assert(table !== null, 'performGfmTableAction: a cell is in a table');
  assert(table.parentElement === host, 'performGfmTableAction: a Markdown table is a block of the text');
  const edited = gfmEditedTable(table, action, gridPlace(cell));
  host.focus();
  richHistoryOf(host).record(() => {
    if (edited === undefined) {
      const line = host.ownerDocument.createElement('p');
      line.append(host.ownerDocument.createElement('br'));
      table.replaceWith(line);
      host.ownerDocument.getSelection()?.collapse(line, 0);
      return;
    }
    table.replaceWith(edited.table);
    const target = edited.table.rows[edited.caret.row]?.cells[edited.caret.column];
    if (target !== undefined) {
      host.ownerDocument.getSelection()?.collapse(target, 0);
    }
  });
}

export function GfmTableMenu(props: { readonly place: TableCaret; readonly onAction: (action: GfmTableAction) => void }) {
  const translate = useTranslate();
  const [anchor, setAnchor] = useState<HTMLElement>();
  const { cell } = props.place;
  const table = cell.closest('table');
  const place = gridPlace(cell);
  const align = table === null ? undefined : columnAlign(table, place.column);
  const entries: MenuEntry[] = [];
  for (const action of GFM_TABLE_ACTIONS) {
    const aligning = alignmentOf(action);
    entries.push({
      kind: 'item',
      id: action,
      label: translate(LABELS[action]),
      // A header row cannot move below a row above it: GFM has one header, the first row.
      ...(action === 'rowAbove' && place.row === 0 ? { disabled: true } : {}),
      ...(aligning === undefined ? {} : { checked: aligning.align === align }),
      onSelect: () => props.onAction(action),
    });
    if (GROUP_ENDS.has(action)) {
      entries.push({ kind: 'divider', id: `after-${action}` });
    }
  }
  return (
    <>
      <TipAnchor text={anchor === undefined ? translate('ui.htmlTable.menu') : undefined}>
        <button
          type="button"
          className="html-block-plus html-table-menu"
          style={{ top: props.place.top, left: props.place.left }}
          aria-label={translate('ui.htmlTable.menu')}
          aria-haspopup="menu"
          aria-expanded={anchor !== undefined}
          // The caret stays in the cell the menu's choice acts on.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => setAnchor(anchor === undefined ? event.currentTarget : undefined)}
        >
          <MoreIcon size={14} />
        </button>
      </TipAnchor>
      <Menu
        open={anchor !== undefined}
        anchor={anchor}
        entries={entries}
        label={translate('ui.htmlTable.menu')}
        widthPxMin={200}
        onClose={() => setAnchor(undefined)}
      />
    </>
  );
}

/** The toolbar's size picker: a grid of cells, the hovered corner naming the size; a press inserts that table. */
export function GfmTablePicker(props: {
  readonly place: { readonly top: number; readonly left: number };
  readonly onPick: (rows: number, columns: number) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [size, setSize] = useState({ rows: 3, columns: 3 });
  const cells = [];
  for (let row = 1; row <= GFM_TABLE_LIMITS.pickRowsMax; row += 1) {
    for (let column = 1; column <= GFM_TABLE_LIMITS.pickColumnsMax; column += 1) {
      const on = row <= size.rows && column <= size.columns;
      cells.push(
        <button
          key={`${String(row)}-${String(column)}`}
          type="button"
          className={on ? 'gfm-table-pick-cell is-on' : 'gfm-table-pick-cell'}
          aria-label={translate('ui.gfmTable.pick', { rows: row, columns: column })}
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => setSize({ rows: row, columns: column })}
          onFocus={() => setSize({ rows: row, columns: column })}
          onClick={() => props.onPick(row, column)}
        />,
      );
    }
  }
  return (
    <div
      className="gfm-table-picker"
      role="dialog"
      aria-label={translate('ui.htmlToolbar.table')}
      style={{ top: props.place.top, left: props.place.left }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          props.onClose();
        }
      }}
    >
      <div className="gfm-table-pick-grid" style={{ gridTemplateColumns: `repeat(${String(GFM_TABLE_LIMITS.pickColumnsMax)}, 16px)` }}>
        {cells}
      </div>
      <div className="gfm-table-pick-size">{translate('ui.gfmTable.size', { rows: size.rows, columns: size.columns })}</div>
    </div>
  );
}
