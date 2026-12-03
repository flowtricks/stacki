import { ErrorToast } from '../../ui/ErrorToast';
import { cmsTransport } from '../../ipc/editorEnvironment';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PickedAsset } from '../../ui/AssetField';
import type { CmsUndo } from './cmsWriter';
import type { CmsSnapshot } from './cmsReader';
import type { DeclaredTypes } from './cmsTypes';
import { assert } from '../../../shared/core/assert';
import { BOUNDARY_LIMITS } from '../../../shared/core/boundary';
import { toRecord } from '../../../shared/core/record';
import { importCmsAsset, writeCmsMeta } from './cmsBridge';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { PlusIcon, CloseIcon, FileIcon, ChevronRightIcon, CopyIcon, TrashIcon, DragIcon, CheckIcon } from '../../ui/Icons';
import useListReorder from '../../ui/useListReorder';
import { contentFieldsOf, titleOf, blankItem, duplicateItem, inferType, isPlainObject } from './cmsSchema';
import CmsSettings from './CmsSettings';
import FieldRow from './CmsField';
import { bestType, withDeclaredTypes } from './cmsTypes';
import { createCmsWriter } from './cmsWriter';
import { createCmsReader, cmsCollection } from './cmsReader';
import { createCmsSchemaOperations } from './cmsOperations';
import { ItemsViewToggle } from './table/ItemsViewToggle';
import { LocalCmsTable } from './table/local/LocalCmsTable';
import { useItemsView } from './table/viewPreference';
import { OpenAsCodeButton } from '../../ui/OpenAsCodeButton';

export interface CmsViewProps {
  readonly project: { readonly path: string };
  readonly rel: string;
  readonly hidden?: boolean;
  readonly settings?: boolean;
  readonly showToast: (message: string, kind: 'error') => void;
  readonly onSaved?: (() => void) | undefined;
  readonly onCloseSettings?: (() => void) | undefined;
  readonly onDeleted?: (() => void) | undefined;
  readonly onClose?: (() => void) | undefined;
  readonly onRecordUndo?: ((command: CmsUndo) => void) | undefined;
  /** Opens the data file, named project-relative, as code; absent where the person cannot (no Files panel, or Studio). */
  readonly onOpenAsCode?: ((file: string) => void) | undefined;
}
type DocumentState = { readonly kind: 'loading' } | { readonly kind: 'ready'; readonly snapshot: CmsSnapshot };

export default function CmsView(props: CmsViewProps) {
  // A file owns its pending edits and cleanup. Switching files remounts this
  // owner, flushing the previous file through its original writer and path.
  return <CmsDocument key={`${props.project.path}\0${props.rel}`} {...props} />;
}
function CmsDocument(props: CmsViewProps) {
  const model = useCmsDocument(props);
  if (model.state.kind === 'loading') {
    return <div className={`cms-view ${props.hidden ? 'hidden' : ''}`} />;
  }
  return <CmsContent model={model} snapshot={model.state.snapshot} />;
}
function useCmsSaved(onSaved: CmsViewProps['onSaved']) {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>();
  const live = useRef(true);
  const callback = useRef(onSaved);
  callback.current = onSaved;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  const markSaved = () => {
    if (live.current) {
      clearTimeout(timer.current);
      setSaved(true);
      timer.current = setTimeout(() => {
        setSaved(false);
        timer.current = undefined;
      }, 1200);
    }
    callback.current?.();
  };
  return { saved, markSaved };
}
function useCmsDocument(props: CmsViewProps) {
  const [state, setState] = useState<DocumentState>({ kind: 'loading' });
  const [selection, setSelection] = useState(0);
  const [query, setQuery] = useState('');
  const translate = useTranslate();
  const { saved, markSaved } = useCmsSaved(props.onSaved);
  const callbacks = useRef({ props, markSaved, translate });
  callbacks.current = { props, markSaved, translate };
  const reload = useRef<() => Promise<void>>(() => Promise.resolve());
  const [writer] = useState(() =>
    createCmsWriter({
      projectPath: props.project.path,
      rel: props.rel,
      report: (message) => callbacks.current.props.showToast(message, 'error'),
      refresh: () => reload.current(),
      saved: () => callbacks.current.markSaved(),
      record: (command) => callbacks.current.props.onRecordUndo?.(command),
      // Read at the moment a label is made, so the language chosen since applies.
      translate: (key, params) => callbacks.current.translate(key, params),
    }),
  );
  useCmsReload({ props, writer, callbacks, reloadRef: reload, setState, setSelection });
  const commit = (items: readonly unknown[]) => {
    writer.queue(items);
    setState((previous) => {
      assert(previous.kind === 'ready', 'CMS edit: document must be loaded');
      return { kind: 'ready', snapshot: { ...previous.snapshot, items } };
    });
  };
  const saveDeclared = async (declared: DeclaredTypes) => {
    setState((previous) => {
      assert(previous.kind === 'ready', 'CMS metadata: document must be loaded');
      return { kind: 'ready', snapshot: { ...previous.snapshot, declared } };
    });
    const result = await writeCmsMeta(props.project.path, props.rel, declared);
    if (!result.ok) {
      props.showToast(result.error, 'error');
    }
  };
  const pickAsset = async (picked: PickedAsset) => {
    const result = await importCmsAsset(props.project.path, props.rel, picked.rel);
    if (!result.ok) {
      props.showToast(result.error, 'error');
    }
    return result;
  };
  const openAsCode = async (): Promise<void> => {
    const open = props.onOpenAsCode;
    assert(open !== undefined, 'CMS open as code: the host offers it');
    // The form's queued edits reach the disk first, so the editor opens on the text the form shows. A failed write
    // has already said so in a toast, and the file is left closed rather than shown without the edit.
    if (await writer.flush()) {
      open(cmsSourcePath(props.rel));
    }
  };
  return {
    ...props,
    state,
    selection,
    setSelection,
    query,
    setQuery,
    saved,
    commit,
    saveDeclared,
    pickAsset,
    openAsCode: props.onOpenAsCode === undefined ? undefined : openAsCode,
  };
}
interface ReloadOptions {
  readonly props: CmsViewProps;
  readonly writer: ReturnType<typeof createCmsWriter>;
  readonly callbacks: React.MutableRefObject<{ props: CmsViewProps; markSaved: () => void; translate: Translator }>;
  readonly reloadRef: React.MutableRefObject<() => Promise<void>>;
  readonly setState: React.Dispatch<React.SetStateAction<DocumentState>>;
  readonly setSelection: React.Dispatch<React.SetStateAction<number>>;
}
function useCmsReload({ props, writer, callbacks, reloadRef, setState, setSelection }: ReloadOptions) {
  useEffect(() => {
    const reader = createCmsReader({
      projectPath: props.project.path,
      rel: props.rel,
      writer,
      report: (message) => callbacks.current.props.showToast(message, 'error'),
      publish: (result) => {
        const detail = result.ok ? '' : result.error.replace(/^(Syntax)?Error:\s*/, '');
        const snapshot = result.ok
          ? result.value
          : {
              collection: cmsCollection(props.rel, undefined, callbacks.current.translate('cms.view.unreadable', { detail })),
              items: [],
              declared: {},
            };
        setState({ kind: 'ready', snapshot });
        setSelection((index) => Math.min(index, Math.max(0, snapshot.items.length - 1)));
      },
    });
    reloadRef.current = () => reader.refresh();
    void reader.refresh();
    const unsubscribe = cmsTransport.onCmsChanged(() => {
      void reader.refresh();
    });
    return () => {
      unsubscribe();
      reader.dispose();
      void writer.flush();
    };
  }, [props.project.path, props.rel, writer, callbacks, reloadRef, setState, setSelection]);
}
type CmsModel = ReturnType<typeof useCmsDocument>;
interface ContentProps {
  readonly model: CmsModel;
  readonly snapshot: CmsSnapshot;
}
function CmsContent({ model, snapshot }: ContentProps) {
  const translate = useTranslate();
  const actions = useCmsItems(model, snapshot);
  const view = useItemsView();
  const schema = createCmsSchemaOperations({
    items: snapshot.items,
    declared: snapshot.declared,
    commit: model.commit,
    saveDeclared: model.saveDeclared,
    report: (message) => model.showToast(message, 'error'),
    translate,
  });
  if (model.settings) {
    return (
      <div className={`cms-view ${model.hidden ? 'hidden' : ''}`}>
        <CmsSettings
          {...schema}
          collection={snapshot.collection}
          items={snapshot.items}
          declared={snapshot.declared}
          saved={model.saved}
          project={model.project}
          showToast={model.showToast}
          onDeleted={model.onDeleted}
          onDone={model.onCloseSettings}
        />
      </div>
    );
  }
  if (view === 'table' && !snapshot.collection.single && snapshot.collection.error === undefined) {
    return (
      <div className={`cms-view cms-view-table ${model.hidden ? 'hidden' : ''}`}>
        <LocalCmsTable
          projectPath={model.project.path}
          rel={model.rel}
          title={snapshot.collection.label}
          items={snapshot.items}
          declared={snapshot.declared}
          commit={model.commit}
          pickAsset={model.rel.includes('#') ? model.pickAsset : undefined}
          onAdd={actions.addItem}
          lead={
            <button className="ghost cms-back" data-tooltip={translate('cms.view.close')} aria-label={translate('cms.view.close')} onClick={model.onClose}>
              <CloseIcon size={13} />
            </button>
          }
          toggle={
            <>
              <ItemsViewToggle />
              {model.openAsCode !== undefined && <OpenAsCodeButton onOpen={model.openAsCode} />}
            </>
          }
          renderItem={(index) => <CmsDetailBody model={{ ...model, selection: index }} snapshot={snapshot} />}
        />
      </div>
    );
  }
  return (
    <div className={`cms-view ${model.hidden ? 'hidden' : ''}`}>
      {/* One object (not a list) has nothing to choose between: its fields fill the view. */}
      {!snapshot.collection.single && <CmsItems model={model} snapshot={snapshot} actions={actions} />}
      <div className="cms-detail">
        <CmsDetailHead model={model} snapshot={snapshot} actions={actions} />
        <CmsDetailBody model={model} snapshot={snapshot} />
      </div>
    </div>
  );
}
function useCmsItems(model: CmsModel, snapshot: CmsSnapshot) {
  const { items, collection } = snapshot;
  const { selection, setSelection, query, setQuery, commit } = model;
  const translate = useTranslate();
  const item = items[selection];
  const addItem = () => {
    assert(collection.error === undefined, 'CMS edit: unreadable collection cannot be edited');
    assert(items.length < BOUNDARY_LIMITS.itemsMax, 'CMS edit: item limit exceeded');
    const next = [...items, blankItem(items)];
    commit(next);
    setSelection(next.length - 1);
    setQuery('');
  };
  const duplicate = () => {
    assert(item !== undefined, 'CMS duplicate: selection is required');
    assert(items.length < BOUNDARY_LIMITS.itemsMax, 'CMS edit: item limit exceeded');
    const next = [...items];
    next.splice(selection + 1, 0, duplicateItem(item));
    commit(next);
    setSelection(selection + 1);
  };
  const removeItem = async () => {
    if (
      !(await confirmDialog({
        title: translate('cms.view.deleteTitle', { title: titleOf(item, selection, translate) }),
        body: translate('cms.view.deleteBody'),
        confirmLabel: translate('cms.delete'),
        danger: true,
      }))
    ) {
      return;
    }
    const next = items.filter((_, index) => index !== selection);
    commit(next);
    setSelection(Math.max(0, Math.min(selection, next.length - 1)));
  };
  const move = (from: number, to: number) => {
    if (from === to) {
      return;
    }
    assert(from >= 0, 'CMS move: source must be nonnegative');
    assert(from < items.length, 'CMS move: source exceeds item count');
    assert(to >= 0, 'CMS move: target must be nonnegative');
    assert(to <= items.length, 'CMS move: target exceeds item count');
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, moved);
    commit(next);
    setSelection(next.indexOf(moved));
  };
  const reorder = useListReorder({ count: items.length, onMove: move, disabled: Boolean(query) });
  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return items.map((item, index) => ({ item, index })).filter(({ item, index }) => !text || titleOf(item, index, translate).toLowerCase().includes(text));
  }, [items, query, translate]);
  return { addItem, duplicate, removeItem, reorder, filtered };
}
type ItemActions = ReturnType<typeof useCmsItems>;
interface ItemProps extends ContentProps {
  readonly actions: ItemActions;
}
function CmsItems({ model, snapshot, actions }: ItemProps) {
  const translate = useTranslate();
  const { collection, items } = snapshot;
  return (
    <div className="cms-items">
      <div className="cms-items-head">
        <span className="cms-items-title">{collection.label}</span>
        {!collection.single && !collection.error && <ItemsViewToggle />}
        {!collection.single && !collection.error && (
          <button className="ghost" data-tooltip={translate('cms.view.newItem')} aria-label={translate('cms.view.newItem')} onClick={actions.addItem}>
            <PlusIcon size={14} />
          </button>
        )}
      </div>
      {!collection.single && items.length > 7 && (
        <div className="cms-search">
          <input
            value={model.query}
            placeholder={translate('cms.view.search')}
            maxLength={BOUNDARY_LIMITS.textLengthMax}
            onChange={(event) => model.setQuery(event.target.value)}
          />
        </div>
      )}
      <div className="cms-item-list">
        {actions.filtered.map(({ item, index }) => (
          <div
            key={index}
            className={['cms-item', index === model.selection ? 'on' : '', actions.reorder.rowClass(index)].join(' ')}
            {...actions.reorder.rowProps(index)}
            onClick={() => model.setSelection(index)}
          >
            <span className="cms-item-grip">
              <DragIcon size={12} />
            </span>
            <span className="cms-item-title">{titleOf(item, index, translate)}</span>
            <ChevronRightIcon size={10} />
          </div>
        ))}
        {items.length === 0 && !collection.error && (
          <div className="props-empty">
            {translate('cms.view.nothingYet')}
            <div style={{ marginTop: 10 }}>
              <button className="primary" onClick={actions.addItem}>
                {translate('cms.view.addFirst')}
              </button>
            </div>
          </div>
        )}
        {items.length > 0 && actions.filtered.length === 0 && <div className="props-empty">{translate('cms.view.noMatch', { query: model.query })}</div>}
      </div>
    </div>
  );
}
function CmsDetailHead({ model, snapshot, actions }: ItemProps) {
  const translate = useTranslate();
  const { collection, items } = snapshot;
  const item = items[model.selection];
  return (
    <div className="cms-detail-head">
      <button className="ghost cms-back" data-tooltip={translate('cms.view.close')} aria-label={translate('cms.view.close')} onClick={model.onClose}>
        <CloseIcon size={13} />
      </button>
      {collection.single && (
        <span className="cms-detail-icon">
          <FileIcon size={14} />
        </span>
      )}
      <span className="cms-detail-title">{item !== undefined && !collection.single ? titleOf(item, model.selection, translate) : collection.label}</span>
      <span className={`cms-saved ${model.saved ? 'on' : ''}`}>
        <CheckIcon size={11} /> {translate('cms.saved')}
      </span>
      <span className="cms-detail-path">src/{filePath(collection.rel)}</span>
      {model.openAsCode !== undefined && <OpenAsCodeButton onOpen={model.openAsCode} />}
      {item !== undefined && !collection.single && (
        <>
          <button className="ghost" data-tooltip={translate('cms.view.duplicate')} aria-label={translate('cms.view.duplicate')} onClick={actions.duplicate}>
            <CopyIcon size={13} />
          </button>
          <button
            className="ghost danger"
            data-tooltip={translate('cms.view.deleteItem')}
            aria-label={translate('cms.view.deleteItem')}
            onClick={() => {
              // The confirm dialog answers; it never rejects, and a refusal changes nothing.
              void actions.removeItem();
            }}
          >
            <TrashIcon size={13} />
          </button>
        </>
      )}
    </div>
  );
}
// A file's single values are addressed `consts.ts#*general`; the file is what it is.
function filePath(rel: string): string {
  return rel.endsWith('#*general') ? rel.slice(0, -'#*general'.length) : rel;
}
// For opening, the file itself: a collection inside a file `consts.ts#CAMPUSES`: the file is
// what comes before the `#`. CMS addresses are relative to `src/`; the answer is project-relative.
function cmsSourcePath(rel: string): string {
  const hash = rel.indexOf('#');
  const file = hash === -1 ? rel : rel.slice(0, hash);
  assert(file.length > 0, 'cmsSourcePath: a CMS address names a file');
  return `src/${file}`;
}
function CmsDetailBody({ model, snapshot }: ContentProps) {
  const translate = useTranslate();
  const { collection, items, declared } = snapshot;
  const item = items[model.selection];
  const fields = withDeclaredTypes(contentFieldsOf(items), declared, []);
  const context = {
    projectPath: model.project.path,
    baseDir: `src/${model.rel}`.replace(/\/[^/]*$/, ''),
    pickAsset: model.rel.includes('#') ? model.pickAsset : undefined,
  };
  const setItemValue = (key: string, value: unknown) => {
    const object = toRecord(item);
    assert(object !== undefined, 'CMS field: selected item must be an object');
    model.commit(items.map((entry, index) => (index === model.selection ? { ...object, [key]: value } : entry)));
  };
  return (
    <div className="cms-detail-body">
      {collection.error && <ErrorToast message={collection.error} />}
      {item !== undefined && !isPlainObject(item) && (
        <div className="cms-card">
          {!collection.single && <h3>{translate('cms.view.basicInfo')}</h3>}
          <FieldRow
            {...context}
            label={translate('cms.view.value')}
            type={inferType(item)}
            value={item}
            onChange={(value) => model.commit(items.map((entry, index) => (index === model.selection ? value : entry)))}
          />
        </div>
      )}
      {isPlainObject(item) && (
        <div className="cms-card">
          {/* One object is the whole view: its title already names it. */}
          {!collection.single && <h3>{translate('cms.view.basicInfo')}</h3>}
          {fields.map((field) => (
            <FieldRow
              key={field.key}
              {...context}
              label={field.label}
              type={item[field.key] === undefined ? field.type : bestType(field.type, item[field.key])}
              value={item[field.key]}
              onChange={(value) => setItemValue(field.key, value)}
            />
          ))}
          {fields.length === 0 && <div className="props-empty">{translate('cms.view.noFields')}</div>}
        </div>
      )}
      {item === undefined && !collection.error && <div className="props-empty">{translate('cms.view.select')}</div>}
    </div>
  );
}
