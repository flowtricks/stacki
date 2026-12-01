// One field set to one value on every chosen item. The value is made in the
// field's own editor, as on any item, and nothing is written until Apply: then
// the source saves it on every chosen item as one step (TableAdapter.apply).
// A unique field (a slug) cannot hold one value on two items, so it is not
// offered once more than one item is chosen.
import { useState } from 'react';
import Dropdown from '../../../ui/Dropdown';
import { reportErrorToast } from '../../../ui/errorNotices';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { assert } from '../../../../shared/core/assert';
import { FieldSheet } from './FieldSheet';
import type { TableAdapter, TableColumn } from './tableTypes';

export function BulkSetSheet(props: { readonly adapter: TableAdapter; readonly rows: readonly number[]; readonly onClose: () => void }) {
  const { adapter, rows } = props;
  const translate = useTranslate();
  assert(rows.length > 0, 'BulkSetSheet: items are chosen');
  const columns = adapter.bulkColumns.filter((column) => !column.unique || rows.length === 1);
  const [key, setKey] = useState(columns[0]?.key);
  const column = columns.find((candidate) => candidate.key === key);
  // Each field starts empty: a value left from another field would not fit it.
  const [values, setValues] = useState<Readonly<Record<string, unknown>>>({});
  const value = column === undefined ? undefined : values[column.key];
  const apply = (close: () => void) => {
    if (column === undefined) {
      return;
    }
    const checked = adapter.checkBulk(column, value);
    if (!checked.ok) {
      reportErrorToast(checked.error);
      return;
    }
    adapter.apply(rows.map((row) => ({ row, column: column.key, value: checked.value })));
    close();
  };
  return (
    <FieldSheet
      title={translate('cms.table.setFieldTitle', { count: rows.length })}
      onClose={props.onClose}
      footer={(close) => (
        <>
          <button type="button" onClick={close}>
            {translate('ui.cancel')}
          </button>
          <button type="button" className="primary" disabled={column === undefined} onClick={() => apply(close)}>
            {translate('cms.table.applyToItems', { count: rows.length })}
          </button>
        </>
      )}
    >
      <Dropdown
        value={key ?? ''}
        ariaLabel={translate('cms.table.field')}
        livePreview={false}
        searchable={columns.length > 8}
        searchPlaceholder={translate('ui.search')}
        options={columns.map((entry: TableColumn) => ({ value: entry.key, label: entry.label, icon: entry.icon }))}
        onChange={(next) => setKey(next)}
      />
      {column !== undefined && (
        <div className="cms-table-bulk-editor" key={column.key}>
          {adapter.renderBulkEditor(column, value, (next) => setValues((previous) => ({ ...previous, [column.key]: next })))}
        </div>
      )}
    </FieldSheet>
  );
}
