// A project data collection (JSON, YAML, a source file's constants) as a table.
// Every item lives in one file, held by the collection view's one writer
// (cmsWriter.ts): writes run one at a time, a burst of edits is one write, a
// failed write stays queued and says so, and a reload never replaces an edit
// not yet on disk. The table only hands that writer a new list of items, the
// way the item editor does, so it inherits all of it: a paste or a bulk set is
// one commit, one write and one undo step. Each cell's editor is the item
// editor's own field (CmsField.tsx).
import { useMemo, useState, type ReactNode } from 'react';
import { assert } from '../../../../../shared/core/assert';
import { err, ok } from '../../../../../shared/core/result';
import type { WireAssetEntry } from '../../../../../shared/ipc/ipcWire';
import { useAssetEntries } from '../../../../ui/AssetField';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { VariableTextSizeIcon } from '../../../../ui/Icons';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import type { Translator } from '../../../../lib/i18n/localeContext';
import CmsField, { type CmsFieldContext } from '../../CmsField';
import { contentFieldsOf, emptyValueFor, inferType, isPlainObject, titleOf, type CmsField as SchemaField, type FieldType } from '../../cmsSchema';
import { FIELD_TYPES } from '../../cmsFieldTypes';
import { withDeclaredTypes, type DeclaredTypes } from '../../cmsTypes';
import { CmsTable } from '../CmsTable';
import { FieldSheet } from '../FieldSheet';
import { TABLE_LIMITS } from '../tableLimits';
import type { TableAdapter, TableColumn, TableRow } from '../tableTypes';
import { localCell, localCellType, localValue, parseLocal, VALUE_COLUMN } from './localCells';
import { localCellValue, localKind } from './localValues';
import { applyLocalChanges } from './localEdits';
import { LocalPreview, type LocalPreviewContext } from './LocalPreview';

export interface LocalTableProps {
  readonly projectPath: string;
  readonly rel: string;
  readonly title: string;
  readonly items: readonly unknown[];
  readonly declared: DeclaredTypes;
  readonly commit: (items: readonly unknown[]) => void;
  readonly pickAsset: CmsFieldContext['pickAsset'];
  readonly onAdd: () => void;
  /** The collection view's header controls, drawn in the table's header. */
  readonly lead: ReactNode;
  readonly toggle: ReactNode;
  /** The item editor for one item, opened over the table. */
  readonly renderItem: (index: number) => ReactNode;
}

type AssetFile = Extract<WireAssetEntry, { readonly isDir: false }>;

/** A column of a data collection, with the field type its values are read as. */
interface LocalColumn extends TableColumn {
  readonly type: FieldType;
}

// Keys a collection names its items by (cmsSchema.ts titleOf); the first one a collection has is pinned.
const TITLE_KEYS = ['name', 'title', 'label', 'heading', 'headline', 'question'];
// Keys that name an item for a route or a lookup: two items may not share one.
const UNIQUE_KEYS = ['slug', 'id'];
const NOT_BULK: readonly FieldType[] = ['code', 'object', 'objects'];

export function LocalCmsTable(props: LocalTableProps) {
  const translate = useTranslate();
  const [opened, setOpened] = useState<number | undefined>(undefined);
  const files = useProjectFiles(props.projectPath);
  const columns = useMemo(() => localColumns(props.items, props.declared, translate), [props.items, props.declared, translate]);
  const adapter = useLocalAdapter(props, columns, files, setOpened);
  const openedTitle = opened === undefined ? undefined : adapter.rows[opened]?.title;
  return (
    <>
      <CmsTable adapter={adapter} title={props.title} lead={props.lead} toggle={props.toggle} />
      {opened !== undefined && openedTitle !== undefined && (
        <FieldSheet title={openedTitle} onClose={() => setOpened(undefined)}>
          <div className="cms-table-item">{props.renderItem(opened)}</div>
        </FieldSheet>
      )}
    </>
  );
}

function useProjectFiles(projectPath: string): ReadonlyMap<string, AssetFile> {
  const entries = useAssetEntries(projectPath);
  return useMemo(() => new Map(entries.filter((entry): entry is AssetFile => !entry.isDir).map((entry) => [entry.rel, entry])), [entries]);
}

function useLocalAdapter(
  props: LocalTableProps,
  columns: readonly LocalColumn[],
  files: ReadonlyMap<string, AssetFile>,
  open: (row: number) => void,
): TableAdapter {
  const translate = useTranslate();
  const { items } = props;
  const folder = `src/${props.rel}`.replace(/\/[^/]*$/, '');
  const fieldContext: CmsFieldContext = { projectPath: props.projectPath, baseDir: folder, pickAsset: props.rel.includes('#') ? props.pickAsset : undefined };
  const preview: LocalPreviewContext = { files, folder };
  const rows = useMemo(() => localRows(items, translate), [items, translate]);
  const typeAt = (row: number, column: TableColumn) => localCellType(columnType(column, columns), localValue(items[row], column.key));
  return {
    projectPath: props.projectPath,
    // A project data file is always the project's own to edit.
    access: { kind: 'edit' },
    // The collection's file names it in the shared views file: the same on every machine that has the project.
    viewKey: `local:${props.rel}`,
    rows,
    columns,
    titleColumn: localTitleColumn(columns),
    cell: (row, column) => localCell(columnType(column, columns), localValue(items[row], column.key)),
    renderPreview: (row, column) => <LocalPreview type={typeAt(row, column)} value={localValue(items[row], column.key)} context={preview} />,
    valueOf: (row, column) => localCellValue(localValue(items[row], column.key)),
    // A data collection has no fixed choices: its text fields take any words.
    choices: () => [],
    inlineText: (row, column) => {
      const value = localValue(items[row], column.key);
      return value === undefined || value === null ? '' : String(value);
    },
    toggled: (row, column) => localValue(items[row], column.key) !== true,
    parse: (row, column, text) => parseLocal(typeAt(row, column), text, translate),
    apply: (changes) => {
      const applied = applyLocalChanges(items, changes);
      if (applied.changed > 0) {
        props.commit(applied.items);
      }
      if (applied.refused > 0) {
        reportErrorToast(translate('cms.table.codeRefused', { count: applied.refused }));
      }
    },
    editValue: (row, column) => localValue(items[row], column.key),
    renderEditor: (row, column, value, onChange) => {
      if (row >= items.length) {
        // The item was removed while its field was open (an edit from elsewhere): nothing to edit.
        return undefined;
      }
      return <CmsField {...fieldContext} label={column.label} type={typeAt(row, column)} value={value} onChange={onChange} />;
    },
    // The field's own editor makes only values its field accepts.
    checkValue: (_row, _column, value) => ok(value),
    commitEdit: (row, column, value) => {
      // The field's own editor may change any value it shows, code included: it is the item editor.
      assert(row < items.length, 'LocalCmsTable: an edited item exists');
      props.commit(
        items.map((item, index) =>
          index === row ? (column.key === VALUE_COLUMN ? value : { ...(isPlainObject(item) ? item : {}), [column.key]: value }) : item,
        ),
      );
    },
    bulkColumns: columns.filter((column) => !NOT_BULK.includes(column.type)),
    renderBulkEditor: (column, value, onChange) => (
      <CmsField {...fieldContext} label={column.label} type={columnType(column, columns)} value={value} onChange={onChange} />
    ),
    checkBulk: (column, value) => {
      const type = columnType(column, columns);
      if (NOT_BULK.includes(type)) {
        return err(translate('cms.table.notPasteable'));
      }
      return ok(value ?? emptyValueFor(type));
    },
    openItem: open,
    addItem: props.onAdd,
    onVisibleRows: undefined,
    onValuesWanted: undefined,
    readCount: undefined,
  };
}

function columnType(column: TableColumn, columns: readonly LocalColumn[]): FieldType {
  return columns.find((candidate) => candidate.key === column.key)?.type ?? 'text';
}

function localRows(items: readonly unknown[], translate: Translator): readonly TableRow[] {
  const rows = items.map((item, index) => {
    const title = titleOf(item, index, translate);
    // The title is part of the key: a box chosen before an edit from elsewhere moved
    // items never stays on a different item that took its place.
    return { key: `${index}\u0000${title}`, index, title };
  });
  assert(
    rows.every((row, index) => row.index === index),
    'localRows: rows are in the file order',
  );
  return rows;
}

/** The field a data collection names its items by, shown as the title column in place of Name; undefined without one. */
export function localTitleColumn(columns: readonly Pick<TableColumn, 'key'>[]): string | undefined {
  const title = TITLE_KEYS.find((key) => columns.some((column) => column.key === key));
  assert(title === undefined || columns.some((column) => column.key === title), 'localTitleColumn: the title column is a field');
  return title;
}

export function localColumns(items: readonly unknown[], declared: DeclaredTypes, translate: Translator): readonly LocalColumn[] {
  if (items.length > 0 && !items.some(isPlainObject)) {
    const sample = items.find((item) => item !== undefined && item !== null && item !== '');
    const type = sample === undefined ? 'text' : inferType(sample);
    return [columnOf({ key: VALUE_COLUMN, label: translate('cms.view.value'), type })];
  }
  const fields = withDeclaredTypes(contentFieldsOf(items), declared, []).slice(0, TABLE_LIMITS.columnsMax);
  return fields.map(columnOf);
}

function columnOf(field: SchemaField): LocalColumn {
  const Icon = FIELD_TYPES.find((entry) => entry.value === field.type)?.Icon ?? VariableTextSizeIcon;
  return {
    key: field.key,
    label: field.label,
    icon: <Icon size={12} />,
    required: false,
    unique: UNIQUE_KEYS.includes(field.key),
    widthPx: TITLE_KEYS.includes(field.key) ? 240 : WIDTHS[field.type],
    align: field.type === 'number' ? 'end' : 'start',
    kind: localKind(field.type),
    options: [],
    type: field.type,
  };
}

const WIDTHS: Readonly<Record<FieldType, number>> = {
  code: 200,
  objects: 130,
  object: 200,
  list: 220,
  boolean: 96,
  number: 110,
  color: 150,
  email: 200,
  phone: 160,
  link: 220,
  image: 190,
  date: 140,
  longtext: 280,
  text: 200,
  empty: 180,
};
