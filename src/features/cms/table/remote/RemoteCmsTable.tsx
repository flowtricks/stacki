// A connected CMS's collection (Sanity, Payload) or the project's Astro content
// collection as a table. Columns are the collection's fields, read from its
// new-item template; each row's values are read only while it is on screen
// (useRemoteRows.ts). Every save is the item editor's own single-field write:
// a draft in a CMS (live where a Payload collection keeps no drafts, as the
// item editor says), a file for an Astro entry. Writes run one at a time
// (remoteWrites.ts); a run of several asks first, since a CMS keeps no undo
// for Stacki to offer. A cell shows its new value at once and goes back to the
// stored one if the write fails.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { assert } from '../../../../../shared/core/assert';
import { err } from '../../../../../shared/core/result';
import type { RemoteDocument, RemoteDocumentList, RemoteDocumentSummary, RemoteResult } from '../../../../../shared/properties/cmsRemote';
import type { RemoteSchemaField, RemoteValue } from '../../../../../shared/properties/cmsRemoteSchema';
import { nameFieldOf } from '../../../../../shared/properties/entryTitle';
import { isAstroContent } from '../../../../../shared/properties/astroContent';
import { remoteTemplate, writeRemoteDocument } from '../../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import type { Translator } from '../../../../lib/i18n/localeContext';
import { confirmDialog } from '../../../../ui/ConfirmDialog';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { WarningTriangleIcon } from '../../../../ui/Icons';
import { createRemoteCache, listKey } from '../../remoteCmsCache';
import { FieldChecksContext, useRemote, type RemoteCmsSelection } from '../../remoteCmsShared';
import { fieldTypeOf } from '../../remoteFieldTypes';
import { fieldTitle } from '../../remoteValues';
import { RemoteField } from '../../RemoteField';
import { useEditContext } from '../../RemoteItemFields';
import { tableAccessOf } from '../../sources/tableAccess';
import { CmsTable } from '../CmsTable';
import { TABLE_LIMITS } from '../tableLimits';
import type { CellChange, TableAdapter, TableColumn, TableRow } from '../tableTypes';
import { checkRemote, parseRemote, remoteCell, remoteText, remoteUnique, remoteValueOf, remoteWidth } from './remoteCells';
import { remoteCellValue, remoteFilterOptions, remoteKind, summaryCellValue } from './remoteCellValues';
import { RemoteCellEditor } from './RemoteCellEditor';
import { RemotePreview } from './RemotePreview';
import { createWriteChain, runWrites, type RemoteChange } from './remoteWrites';
import { referenceTargets, useReferenceTitles } from './useReferenceTitles';
import { useRemoteRows, type RemoteRows } from './useRemoteRows';
import { formulaLike, useCsvTableEdits, type CsvTableEdits } from '../../sources/csv/useCsvTableEdits';
import TipAnchor from '../../../../ui/TipAnchor';

/** A collection's new-item template, read once per collection: its fields are the table's columns. */
const TEMPLATES = createRemoteCache<RemoteDocument>(32);

export interface RemoteTableProps {
  readonly projectPath: string;
  readonly selection: RemoteCmsSelection;
  readonly list: RemoteDocumentList;
  readonly title: string;
  readonly lead: ReactNode;
  readonly toggle: ReactNode;
  readonly onOpen: (item: RemoteDocumentSummary) => void;
  readonly onCreate: () => void;
  /** The collection's list changed (a title was edited): read it again. */
  readonly onSaved: () => void;
}

export function RemoteCmsTable(props: RemoteTableProps) {
  const { projectPath, selection } = props;
  const connectionId = selection.connection.id;
  const { result } = useRemote(TEMPLATES, listKey(connectionId, selection.collection), () => remoteTemplate(projectPath, connectionId, selection.collection));
  const template = result?.ok === true ? result.value : undefined;
  const rows = useRemoteRows(projectPath, connectionId);
  const referenceOptions = useReferenceTitles(
    projectPath,
    connectionId,
    useMemo(() => referenceTargets((template?.fields ?? []).map((field) => field.type)), [template]),
  );
  const csv = useCsvTableEdits({
    projectPath,
    collection: selection.collection,
    list: props.list,
    labelOf: (field) => (template?.fields.find((each) => each.name === field)?.title ?? field) || field,
    onChanged: () => {
      rows.reread();
      props.onSaved();
    },
  });
  const adapter = useRemoteAdapter({ ...props, template, rows, referenceOptions, csv });
  return (
    <>
      <CmsTable adapter={adapter} title={props.title} lead={props.lead} toggle={props.toggle} />
      {csv.dialog}
    </>
  );
}

interface AdapterInput extends RemoteTableProps {
  readonly template: RemoteDocument | undefined;
  readonly rows: RemoteRows;
  readonly referenceOptions: ReturnType<typeof useReferenceTitles>;
  /** A CSV source's own gestures: one write and one undo step each, in place of single-field writes. */
  readonly csv: CsvTableEdits;
}

function useRemoteAdapter(input: AdapterInput): TableAdapter {
  const { projectPath, selection, list, template, rows } = input;
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const connectionId = selection.connection.id;
  const enforced = isAstroContent(selection.connection);
  const rules = { enforced, translate };
  const bulkContext = useEditContext(projectPath, connectionId, template);
  const pending = usePending();
  const chain = useRef(createWriteChain()).current;
  const fields = useMemo(() => (template?.fields ?? []).slice(0, TABLE_LIMITS.columnsMax), [template]);
  const references = input.referenceOptions;
  const columns = useMemo(
    () =>
      fields.map((field) =>
        columnOf(
          field,
          field.titleRef === undefined ? fieldTitle(field) : translateDescribed({ message: field.title, messageRef: field.titleRef }),
          remoteFilterOptions(field.type, references),
        ),
      ),
    // `rows.version` moves as reference titles and items are read, so a reference column's filter offers them.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rows.version` names reads landing
    [fields, translateDescribed, references, rows.version],
  );
  const [valuesWanted, setValuesWanted] = useState(false);
  const ids = useMemo(() => list.documents.map((document) => document.id), [list]);
  const readCount = useMemo(
    () => ({ read: ids.filter((id) => rows.documentOf(id)?.ok === true).length, total: ids.length }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rows.version` names reads landing
    [ids, rows.version],
  );
  useEffect(() => {
    rows.requestAll(valuesWanted ? ids : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rows.requestAll` is stable for a connection
  }, [valuesWanted, ids]);
  const tableRows = useMemo(() => remoteRows(list), [list]);
  // A collection with its own name field (`name`, `title`, ...) shows it as the title column, not beside a Name column.
  const titleColumn = useMemo(() => remoteTitleColumn(fields), [fields]);
  const access = tableAccessOf(list.source, { projectPath, collection: selection.collection }, translate);
  const editable = access.kind === 'edit';
  const schemaOf = (key: string) => fields.find((field) => field.name === key);
  const idOf = (row: number) => list.documents[row]?.id ?? '';
  const stored = (row: number) => rows.documentOf(idOf(row));
  const fieldAt = (row: number, key: string): RemoteSchemaField | undefined => {
    const document = stored(row);
    return (document?.ok === true ? document.value.fields.find((field) => field.name === key) : undefined) ?? schemaOf(key);
  };
  const valueAt = (row: number, key: string): RemoteValue | undefined => {
    const shown = pending.get(idOf(row), key);
    if (shown !== undefined) {
      return shown.value;
    }
    const document = stored(row);
    return document?.ok === true ? document.value.fields.find((field) => field.name === key)?.value : undefined;
  };
  const write = (changes: readonly RemoteChange[]) => {
    pending.hold(changes);
    if (input.csv.active) {
      // One gesture, one write, one undo step; the rows are read again once it lands.
      void chain(async () => {
        await input.csv.cells(changes.map((change) => ({ row: change.id, field: change.field, value: change.value })));
        for (const change of changes) {
          pending.release(change);
        }
      });
      return;
    }
    void chain(async () => {
      const outcome = await runWrites(
        changes,
        (change) => writeRemoteDocument(projectPath, connectionId, { id: change.id, field: change.field, value: change.value }),
        (change, result) => settle(change, result),
      );
      input.onSaved();
      if (outcome.failed > 0) {
        reportErrorToast(translate('cms.table.saveFailed', { count: outcome.failed, reason: outcome.reason ?? '' }));
      }
    });
  };
  const settle = (change: RemoteChange, result: RemoteResult<RemoteDocument>) => {
    if (result.ok) {
      rows.remember(result.value);
    }
    pending.release(change);
  };
  return {
    projectPath,
    access,
    viewKey: `remote:${connectionId}:${selection.collection}`,
    rows: tableRows,
    columns,
    titleColumn,
    cell: (row, column) => {
      const document = stored(row);
      if (document === undefined && column.key === titleColumn) {
        // The list already names every entry, so the title column reads at once, before the entry itself is read.
        return { edit: 'locked', text: tableRows[row]?.title, pasteable: false, loading: false };
      }
      const field = fieldAt(row, column.key);
      if (document === undefined || field === undefined) {
        return { edit: 'locked', text: undefined, pasteable: false, loading: document === undefined };
      }
      if (!document.ok) {
        return { edit: 'locked', text: undefined, pasteable: false, loading: false };
      }
      return remoteCell(field, valueAt(row, column.key));
    },
    renderPreview: (row, column) => {
      const document = stored(row);
      const field = fieldAt(row, column.key);
      if (document?.ok !== true || field === undefined) {
        return document?.ok === false ? <ReadFailed message={translateDescribed(document)} /> : undefined;
      }
      const context = {
        assets: new Map(document.value.assets.map((asset) => [asset.id, asset])),
        folder: folderOf(document.value),
        referenceOptions: input.referenceOptions,
      };
      const preview = <RemotePreview type={field.type} value={valueAt(row, column.key)} context={context} />;
      // A CSV cell a spreadsheet app might run as a formula keeps its value; the tooltip says why it is marked.
      return input.csv.active && formulaLike(valueAt(row, column.key)) ? (
        <TipAnchor text={translate('cmsSources.table.formulaTip')} className="cms-table-formula">
          {preview}
        </TipAnchor>
      ) : (
        preview
      );
    },
    valueOf: (row, column) => {
      const field = schemaOf(column.key);
      if (field === undefined) {
        return undefined;
      }
      const document = stored(row);
      if (document?.ok !== true) {
        return summaryCellValue(field.type, list.documents[row]?.cells?.[column.key]);
      }
      return remoteCellValue(fieldAt(row, column.key)?.type ?? field.type, valueAt(row, column.key), references);
    },
    choices: (row, column) => {
      const type = fieldAt(row, column.key)?.type;
      return type?.kind === 'string' ? type.options.map((option) => ({ value: option.value, label: option.title })) : [];
    },
    inlineText: (row, column) => {
      const field = fieldAt(row, column.key);
      return field === undefined ? '' : (remoteText(field.type, valueAt(row, column.key)) ?? '');
    },
    toggled: (row, column) => valueAt(row, column.key) !== true,
    parse: (row, column, text) => {
      const field = fieldAt(row, column.key);
      assert(field !== undefined, 'RemoteCmsTable: a pasted column is a field');
      return parseRemote(field, text, rules);
    },
    apply: (changes) =>
      void confirmAndWrite(
        changes.map((change) => toRemote(change, idOf)),
        // A CSV source's paste is one undoable step: nothing to confirm.
        { many: changes.length > 1 && !input.csv.active, enforced, template, translate },
        write,
      ),
    editValue: (row, column) => valueAt(row, column.key),
    renderEditor: (row, column, value, onChange) => (
      <RemoteCellEditor
        projectPath={projectPath}
        connectionId={connectionId}
        id={idOf(row)}
        field={column.key}
        enforced={enforced}
        value={remoteValueOf(value)}
        onChange={onChange}
      />
    ),
    checkValue: (row, column, value) => {
      const field = fieldAt(row, column.key);
      // As the item editor does: an Astro entry's required field is not emptied, and the field's rules hold.
      return field === undefined ? err(translate('cms.table.notPasteable')) : checkRemote(field, value, rules);
    },
    commitEdit: (row, column, value) => write([{ id: idOf(row), field: column.key, value: remoteValueOf(value) }]),
    bulkColumns: editable ? columns.filter((column) => schemaOf(column.key)?.readOnly === undefined) : [],
    renderBulkEditor: (column, value, onChange) => {
      const field = schemaOf(column.key);
      return field === undefined ? undefined : (
        <FieldChecksContext.Provider value="shown">
          <RemoteField field={field} value={remoteValueOf(value)} context={bulkContext} onChange={onChange} />
        </FieldChecksContext.Provider>
      );
    },
    checkBulk: (column, value) => {
      const field = schemaOf(column.key);
      assert(field !== undefined, 'RemoteCmsTable: a bulk column is a field');
      return checkRemote(field, value, rules);
    },
    openItem: (row) => {
      const item = list.documents[row];
      if (item !== undefined) {
        input.onOpen(item);
      }
    },
    addItem: editable ? (input.csv.active ? () => void input.csv.addRow() : input.onCreate) : undefined,
    columnEdits: input.csv.columnEdits,
    onVisibleRows: (shown) => rows.request(shown.map(idOf).filter((id) => id !== '')),
    onValuesWanted: setValuesWanted,
    readCount,
  };
}

// A run of several writes asks first: a CMS keeps no undo Stacki can offer.
async function confirmAndWrite(
  changes: readonly RemoteChange[],
  how: { readonly many: boolean; readonly enforced: boolean; readonly template: RemoteDocument | undefined; readonly translate: Translator },
  write: (changes: readonly RemoteChange[]) => void,
): Promise<void> {
  if (changes.length > TABLE_LIMITS.writesQueuedMax) {
    reportErrorToast(how.translate('cms.table.tooLarge'));
    return;
  }
  if (how.many) {
    const items = new Set(changes.map((change) => change.id)).size;
    const body = how.enforced ? 'cms.table.confirmFilesBody' : how.template?.appliesLive === true ? 'cms.table.confirmLiveBody' : 'cms.table.confirmDraftBody';
    const confirmed = await confirmDialog({
      title: how.translate('cms.table.confirmTitle', { count: items }),
      body: how.translate(body),
      confirmLabel: how.translate('cms.table.confirmAction'),
    });
    if (!confirmed) {
      return;
    }
  }
  write(changes);
}

function toRemote(change: CellChange, idOf: (row: number) => string): RemoteChange {
  const id = idOf(change.row);
  assert(id !== '', 'RemoteCmsTable: a change names a listed item');
  return { id, field: change.column, value: remoteValueOf(change.value) };
}

function remoteRows(list: RemoteDocumentList): readonly TableRow[] {
  const rows = list.documents.map((document, index) => ({ key: document.id, index, title: document.title }));
  assert(new Set(rows.map((row) => row.key)).size === rows.length, 'remoteRows: every item is listed once');
  return rows;
}

/** The plain text field the entries are named by (entryTitle.ts), shown as the title column; undefined without one. */
export function remoteTitleColumn(fields: readonly RemoteSchemaField[]): string | undefined {
  const text = fields.filter((field) => isPlainText(field.type)).map((field) => field.name);
  const named = nameFieldOf(text);
  assert(named === undefined || fields.some((field) => field.name === named), 'remoteTitleColumn: the title column is a field');
  return named;
}

// One line of words a person writes: not a choice (its value is an id), not a picture's path, not formatted text.
function isPlainText(type: RemoteSchemaField['type']): boolean {
  if (type.kind !== 'string') {
    return false;
  }
  if (type.asset !== undefined || type.format !== undefined) {
    return false;
  }
  return type.options.length === 0;
}

function columnOf(field: RemoteSchemaField, title: string, options: TableColumn['options']): TableColumn {
  const Icon = fieldTypeOf(field.type).icon;
  return {
    key: field.name,
    label: title || fieldTitle(field),
    icon: <Icon size={12} />,
    required: field.required,
    unique: remoteUnique(field),
    widthPx: remoteWidth(field.type),
    align: field.type.kind === 'number' ? 'end' : 'start',
    kind: remoteKind(field.type),
    options,
  };
}

function folderOf(document: RemoteDocument): string | undefined {
  return document.file?.split('/').slice(0, -1).join('/');
}

function ReadFailed(props: { readonly message: string }) {
  return (
    <span className="cms-table-failed" data-tip={props.message} role="img" aria-label={props.message}>
      <WarningTriangleIcon size={12} />
    </span>
  );
}

// Values written but not yet answered for, shown in their cells meanwhile.
function usePending() {
  const held = useRef(new Map<string, { readonly value: RemoteValue | undefined; readonly count: number }>());
  const [, setVersion] = useState(0);
  const keyOf = (id: string, field: string) => `${id}\u0000${field}`;
  return {
    get: (id: string, field: string) => held.current.get(keyOf(id, field)),
    hold: (changes: readonly RemoteChange[]) => {
      for (const change of changes) {
        const key = keyOf(change.id, change.field);
        held.current.set(key, { value: change.value, count: (held.current.get(key)?.count ?? 0) + 1 });
      }
      setVersion((value) => value + 1);
    },
    release: (change: RemoteChange) => {
      const key = keyOf(change.id, change.field);
      const entry = held.current.get(key);
      if (entry !== undefined) {
        // A later write to the same cell keeps showing until it too is answered.
        if (entry.count > 1) {
          held.current.set(key, { ...entry, count: entry.count - 1 });
        } else {
          held.current.delete(key);
        }
      }
      setVersion((value) => value + 1);
    },
  };
}
