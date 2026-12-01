// The button at the corner of the table the caret is in, and the menu it opens: a row below, a column after, or the
// caret's row or column taken out.
import { useState } from 'react';
import { assert } from '../../shared/core/assert';
import { richHistoryOf } from '../../shared/page/richBlockDom';
import type { MessageKey } from '../lib/i18n/localeContext';
import { useTranslate } from '../lib/i18n/useTranslate';
import { MoreIcon } from './Icons';
import Menu, { type MenuEntry } from './Menu';
import { cellAt, cellPlace, editedTable, TABLE_ACTIONS, type TableAction } from './richTextTables';
import TipAnchor from './TipAnchor';

/** The cell the caret is in, and where its table's button goes in the field. */
export interface TableCaret {
  readonly cell: HTMLTableCellElement;
  readonly top: number;
  readonly left: number;
}

const LABELS = {
  rowBelow: 'ui.htmlTable.rowBelow',
  columnAfter: 'ui.htmlTable.columnAfter',
  deleteRow: 'ui.htmlTable.deleteRow',
  deleteColumn: 'ui.htmlTable.deleteColumn',
} as const satisfies Record<TableAction, MessageKey>;

const BUTTON_PX = 24;

export function tableCaretIn(host: HTMLElement): TableCaret | undefined {
  const selection = host.ownerDocument.getSelection();
  const node = selection?.anchorNode ?? undefined;
  if (node === undefined || !host.contains(node)) {
    return undefined;
  }
  const cell = (node instanceof Element ? node : node.parentElement)?.closest('td, th') ?? undefined;
  const table = cell?.closest('table') ?? undefined;
  if (!(cell instanceof HTMLTableCellElement) || table === undefined || !host.contains(table) || table === host) {
    return undefined;
  }
  const field = host.closest('.html-field') ?? host;
  const box = field.getBoundingClientRect();
  const rect = table.getBoundingClientRect();
  // Over the table's end corner, kept inside the field.
  const left = Math.min(Math.max(rect.right - box.left - BUTTON_PX, 4), Math.max(box.width - BUTTON_PX - 4, 4));
  return { cell, top: Math.max(rect.top - box.top - Math.floor(BUTTON_PX / 2), 4), left };
}

/** Carries out `action` on the table `cell` is in, as one step of the editor's history, with the caret left in it. */
export function performTableAction(host: HTMLElement, cell: HTMLTableCellElement, action: TableAction): void {
  const table = cell.closest('table');
  assert(table !== null, 'A cell is in a table');
  assert(host.contains(table), 'The table is in the editor');
  // The history keeps the editor's own blocks: the one holding the table is what is replaced.
  let block: Element = table;
  while (block.parentElement !== null && block.parentElement !== host) {
    block = block.parentElement;
  }
  const place = cellPlace(table, cell);
  const copy = block.cloneNode(true);
  assert(copy instanceof Element, 'A cloned block is an element');
  const inner = block === table ? copy : copy.querySelectorAll('table')[Array.from(block.querySelectorAll('table')).indexOf(table)];
  assert(inner instanceof HTMLTableElement, 'The copy holds the table');
  const edited = editedTable(inner, action, place);
  const empty = edited === undefined && block === table;
  if (block !== table) {
    if (edited === undefined) {
      inner.remove();
    } else {
      inner.replaceWith(edited);
    }
  }
  const replacement = block === table ? edited : copy;
  host.focus();
  richHistoryOf(host).record(() => {
    if (replacement === undefined) {
      const line = host.ownerDocument.createElement('p');
      line.append(host.ownerDocument.createElement('br'));
      block.replaceWith(line);
      host.ownerDocument.getSelection()?.collapse(line, 0);
      return;
    }
    block.replaceWith(replacement);
    const placed = replacement instanceof HTMLTableElement ? replacement : replacement.querySelector('table');
    const next = {
      row: action === 'rowBelow' ? place.row + 1 : place.row,
      column: action === 'columnAfter' ? place.column + 1 : place.column,
    };
    const target = placed === null ? undefined : cellAt(placed, next);
    if (target !== undefined) {
      host.ownerDocument.getSelection()?.collapse(target, 0);
    }
  });
  assert(!empty || !host.contains(table), 'An emptied table is gone');
}

export function HtmlTableMenu(props: { readonly place: TableCaret; readonly onAction: (action: TableAction) => void }) {
  const translate = useTranslate();
  const [anchor, setAnchor] = useState<HTMLElement>();
  const entries: readonly MenuEntry[] = TABLE_ACTIONS.map((action) => ({
    kind: 'item',
    id: action,
    label: translate(LABELS[action]),
    onSelect: () => props.onAction(action),
  }));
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
      <Menu open={anchor !== undefined} anchor={anchor} entries={entries} label={translate('ui.htmlTable.menu')} onClose={() => setAnchor(undefined)} />
    </>
  );
}
