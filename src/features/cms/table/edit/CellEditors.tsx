// The editor open over a cell, if any: the long-text box, the choice list or the field's own editor, each anchored to
// the cell it edits (gridEditing.ts says which a cell gets). A line of text or a number is typed into the cell itself
// (InlineEditor.tsx, drawn by the body); everything else is drawn here, above the grid.
import { cellOf } from '../tableColumns';
import type { TableAdapter, TableColumn } from '../tableTypes';
import type { GridEditing } from '../gridEditing';
import type { CellFinish, DraftFinish } from '../useTableGrid';
import { ChoiceEditor } from './ChoiceEditor';
import { DraftEditor } from './DraftEditor';
import { LongTextEditor } from './LongTextEditor';

export function CellEditors(props: {
  readonly adapter: TableAdapter;
  readonly columns: readonly TableColumn[];
  readonly editing: GridEditing;
  readonly coarse: boolean;
  readonly cellId: (row: number, column: number) => string;
  readonly grid: { readonly order: readonly number[]; readonly finishCell: (finish: CellFinish) => void; readonly finishDraft: (finish: DraftFinish) => void };
  readonly onDone: () => void;
}) {
  const { adapter, editing, grid } = props;
  if (editing.kind !== 'longtext' && editing.kind !== 'choice' && editing.kind !== 'sheet') {
    return undefined;
  }
  const column = props.columns[editing.at.column];
  const row = editing.kind === 'sheet' ? editing.row : grid.order[editing.at.row];
  if (column === undefined || row === undefined) {
    return undefined;
  }
  const anchor = document.getElementById(props.cellId(editing.at.row, editing.at.column)) ?? undefined;
  const title = adapter.rows[row]?.title;
  const label = title === undefined ? column.label : `${column.label}, ${title}`;
  const finishCell = (finish: CellFinish) => {
    grid.finishCell(finish);
    props.onDone();
  };
  switch (editing.kind) {
    case 'longtext':
      return <LongTextEditor key={`${row}:${column.key}`} anchor={anchor} initial={editing.initial} label={label} onFinish={finishCell} />;
    case 'choice':
      return (
        <ChoiceEditor
          key={`${row}:${column.key}`}
          anchor={anchor}
          options={adapter.choices(row, column)}
          current={cellOf(adapter, row, column).text ?? ''}
          query={editing.query}
          label={label}
          onFinish={finishCell}
        />
      );
    case 'sheet':
      return (
        <DraftEditor
          key={`${row}:${column.key}`}
          anchor={anchor}
          coarse={props.coarse}
          title={column.label}
          subtitle={title}
          initial={adapter.editValue(row, column)}
          render={(value, onChange) => adapter.renderEditor(row, column, value, onChange)}
          onFinish={(finish) => {
            grid.finishDraft(finish);
            props.onDone();
          }}
        />
      );
    default: {
      const exhaustive: never = editing;
      return exhaustive;
    }
  }
}
