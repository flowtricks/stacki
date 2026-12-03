// A connected CMS inside the CMS panel, or the project's own Astro content
// collections: its collections, in the order its own editor lists them. Only
// content collections can be added here (to the content config); an empty set
// of them says so and offers the first. A collection opens in the main view (RemoteCmsView.tsx),
// as a table of its items; one holding a single item opens that item. The open
// collection stays highlighted here.
import { ErrorToast } from '../../ui/ErrorToast';
import React, { useEffect, useState } from 'react';
import { cmsTransport } from '../../ipc/editorEnvironment';
import { useTranslate, useTranslateDescribed } from '../../lib/i18n/useTranslate';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import './remoteCms.css';
import { ContentCollectionIcon } from '../../ui/ElementIcons';
import { ChevronRightIcon, CmsIcon, GearIcon, PlusIcon } from '../../ui/Icons';
import { SanityTypeIcon } from './SanityTypeIcon';
import { sourceDescriptor, type CmsSourceKind } from '../../../shared/properties/cmsSources/sourceKinds';
import { SourceKindIcon } from './sources/sourceIcons';
import { createContentCollection, remoteCollections, remoteDocuments } from '../../ipc/remoteSource';
import { isAstroContent, type CmsSource } from '../../../shared/properties/astroContent';
import type { RemoteCollection, RemoteStatus } from '../../../shared/properties/cmsRemote';
import { labelize } from './cmsSchema';
import { ConnectionLogo, Loading, useRemote, type RemoteCmsSelection } from './remoteCmsShared';
import { COLLECTIONS, DOCUMENT_LISTS, listKey } from './remoteCmsCache';
import { PanelHeader } from '../../ui/PanelHeader';
import type { SourceStart } from '../../../shared/properties/cmsSources/csvSourceContract';
import type { GeneratedSourceKind } from '../../../shared/properties/cmsSources/sourceKinds';
import { sourceStart } from '../../ipc/remoteSource';
import { AddSourceMenu } from './sources/AddSourceMenu';
import { AddSourceDialog } from './sources/addSource/AddSourceDialog';
import { SourceUndoContext, type RecordSourceUndo } from './sources/sourceUndo';

interface Props {
  readonly projectPath: string;
  readonly connection: CmsSource;
  readonly selected: RemoteCmsSelection | undefined;
  readonly onOpen: (selection: RemoteCmsSelection | undefined) => void;
  readonly onClose: () => void;
  /** The app's undo history, for a source added here; absent where the host keeps none. */
  readonly onRecordUndo?: RecordSourceUndo | undefined;
  /** Opens a project file in the code view (a content config written as code); absent where the host has none. */
  readonly onOpenFile?: ((path: string) => void) | undefined;
}

export function RemoteCmsBrowser(props: Props) {
  const { projectPath, connection } = props;
  const [opening, setOpening] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  // The Add source dialog's kind while it is open, and the collection it added, opened once it closes.
  const [adding, setAdding] = useState<GeneratedSourceKind | undefined>(undefined);
  const [added, setAdded] = useState<string | undefined>(undefined);
  const start = useSourceSupport(projectPath, { files: isAstroContent(connection) });
  const collections = useRemote(COLLECTIONS, connection.id, () => remoteCollections(projectPath, connection.id));
  useProjectChanges(connection, collections.retry);
  // A collection of one item opens that item: there is nothing to choose.
  const open = async (entry: RemoteCollection) => {
    // The open collection's row closes it again.
    if (props.selected?.collection === entry.name) {
      props.onOpen(undefined);
      return;
    }
    let item: RemoteCmsSelection['item'];
    // A content collection always opens on its list: its one entry is one of many to come.
    if (entry.count === 1 && !isAstroContent(connection)) {
      setOpening(entry.name);
      item = await onlyItem(projectPath, connection.id, entry.name);
      setOpening(undefined);
    }
    props.onOpen({ connection, collection: entry.name, item });
  };
  // A new content collection shows in the list at once and opens, empty, beside it.
  const created = (entry: RemoteCollection) => {
    setCreating(false);
    const kept = collections.result?.ok ? collections.result.value : [];
    collections.replace([...kept, entry]);
    collections.retry();
    props.onOpen({ connection, collection: entry.name, item: undefined });
  };
  return (
    <SourceUndoContext.Provider value={props.onRecordUndo}>
      <div className="panel-section grow">
        <BrowserHeader
          connection={connection}
          onBack={() => {
            props.onOpen(undefined);
            props.onClose();
          }}
          onCreate={isAstroContent(connection) ? () => setCreating(true) : undefined}
          addSource={isAstroContent(connection) ? <AddSourceMenu start={start} onCollection={() => setCreating(true)} onSource={setAdding} /> : undefined}
        />
        <div className="panel-body">
          {creating && <CreateCollectionRow projectPath={projectPath} onCreated={created} onCancel={() => setCreating(false)} />}
          <Loading result={collections.result} retry={collections.retry}>
            {(loaded) =>
              loaded.length === 0 && isAstroContent(connection) ? (
                !creating && <EmptyContent onCreate={() => setCreating(true)} />
              ) : (
                <CollectionList
                  files={isAstroContent(connection)}
                  collections={loaded}
                  selected={opening ?? props.selected?.collection}
                  onOpen={(entry) => void open(entry)}
                  onSettings={(entry) => props.onOpen(settingsOf(connection, entry))}
                />
              )
            }
          </Loading>
        </div>
        {adding !== undefined && (
          <AddSourceDialog
            projectPath={projectPath}
            kind={adding}
            onOpenFile={props.onOpenFile}
            onAdded={(name) => {
              setAdded(name);
              collections.retry();
            }}
            onClose={() => {
              setAdding(undefined);
              if (added !== undefined) {
                setAdded(undefined);
                props.onOpen({ connection, collection: added, item: undefined });
              }
            }}
          />
        )}
      </div>
    </SourceUndoContext.Provider>
  );
}

// What the site supports for new sources, read once when the content collections open, so the Add source menu can
// say at once that a kind is off; it is only a hint, and the dialog reads it again.
function useSourceSupport(projectPath: string, { files }: { readonly files: boolean }): SourceStart | undefined {
  const [start, setStart] = useState<SourceStart | undefined>(undefined);
  useEffect(() => {
    if (!files) {
      return undefined;
    }
    let current = true;
    void sourceStart(projectPath).then((result) => {
      if (current && result.ok) {
        setStart(result.value);
      }
    });
    return () => {
      current = false;
    };
  }, [projectPath, files]);
  return start;
}

// A collection's one item; a kept list answers at once, and only an unread one waits.
async function onlyItem(projectPath: string, connectionId: string, collection: string): Promise<RemoteCmsSelection['item']> {
  const key = listKey(connectionId, collection);
  const kept = DOCUMENT_LISTS.get(key);
  const listed = kept?.ok ? kept : await DOCUMENT_LISTS.load(key, () => remoteDocuments(projectPath, connectionId, collection));
  const only = listed.ok && listed.value.documents.length === 1 ? listed.value.documents[0] : undefined;
  return only && { id: only.id, title: only.title === only.id ? labelize(collection) : only.title };
}

// Content collections read again when the project's content changes: a rename or
// delete in their settings, or an edit from elsewhere. A CMS is read when opened.
function useProjectChanges(connection: CmsSource, reread: () => void): void {
  const files = isAstroContent(connection);
  useEffect(() => (files ? cmsTransport.onCmsChanged(reread) : undefined), [files, reread]);
}

// A collection's settings, open in the main view in place of its items.
function settingsOf(connection: CmsSource, entry: RemoteCollection): RemoteCmsSelection {
  return { connection, collection: entry.name, item: undefined, mode: 'settings' };
}

function BrowserHeader(props: {
  readonly connection: CmsSource;
  readonly onBack: () => void;
  /** Where a new collection is made; absent for a CMS, whose schema is its own code. */
  readonly onCreate: (() => void) | undefined;
  /** The Add source menu, in the place of the plain + for the project's content collections. */
  readonly addSource: React.ReactNode;
}) {
  const { connection } = props;
  const translate = useTranslate();
  return (
    <PanelHeader
      back={{ label: translate('cmsRemote.collection.allCollections'), onBack: props.onBack }}
      lead={
        <span className="remote-cms-logo">
          <ConnectionLogo kind={connection.kind} />
        </span>
      }
      // The CMS's name, as its row in the panel shows it; the dataset's is the tooltip.
      title={sourceName(connection, translate)}
      titleHint={connection.label}
      actions={
        props.addSource ??
        (props.onCreate && (
          <button
            className="ghost"
            data-tooltip={translate('cmsRemote.collection.new')}
            aria-label={translate('cmsRemote.collection.new')}
            onClick={props.onCreate}
          >
            <PlusIcon size={14} />
          </button>
        ))
      }
    />
  );
}

// A project collection's icon: the CMS icon for the plain kinds (as always), the source kind's own icon for a
// spreadsheet, a web source or a collection built by code, with the kind's name as its tooltip.
function FileCollectionIcon(props: { readonly kind: CmsSourceKind | undefined }) {
  const translate = useTranslate();
  if (props.kind === undefined || props.kind === 'content-collection' || props.kind === 'data-file') {
    return <CmsIcon size={14} />;
  }
  const label = translate(sourceDescriptor(props.kind).labelKey);
  return (
    <span className="cms-collection-kind" data-tooltip={label} aria-label={label} role="img">
      <SourceKindIcon kind={props.kind} size={14} />
    </span>
  );
}

function CollectionList(props: {
  /** The project's content collections, drawn with the CMS panel's own icon. */
  readonly files: boolean;
  readonly collections: readonly RemoteCollection[];
  readonly selected: string | undefined;
  readonly onOpen: (collection: RemoteCollection) => void;
  /** Opens a content collection's settings; a CMS's schema is its own code. */
  readonly onSettings: (collection: RemoteCollection) => void;
}) {
  const translate = useTranslate();
  return props.collections.map((collection) => (
    <div
      key={collection.name}
      className={`cms-collection is-counted ${collection.name === props.selected ? 'on' : ''}`}
      onClick={() => props.onOpen(collection)}
    >
      {props.files ? <FileCollectionIcon kind={collection.sourceKind} /> : <SanityTypeIcon symbol={collection.icon} size={14} />}
      {/* One label: the name gives way (cut short) before its count does. */}
      <span className="cms-collection-label">
        <span className="cms-collection-name">{labelize(collection.name)}</span>
        <span className="cms-collection-count">{translate('cmsRemote.collection.itemCount', { count: collection.count })}</span>
      </span>
      {/* On hover or focus the arrow gives way to the settings, as a CMS's own list does, in a slot of fixed width. */}
      <span className="cms-collection-end">
        <span className="cms-collection-chevron">
          <ChevronRightIcon size={10} />
        </span>
        {props.files && (
          <button
            type="button"
            className="ghost cms-collection-settings"
            data-tooltip={translate('cmsRemote.collection.settings')}
            aria-label={translate('cmsRemote.collection.settings')}
            onClick={(event) => {
              event.stopPropagation();
              props.onSettings(collection);
            }}
          >
            <GearIcon size={13} />
          </button>
        )}
      </span>
    </div>
  ));
}

// A name typed in place, as a local collection's is: Enter creates, Escape or an
// empty name leaves. A name the config refuses stays, with the reason under it.
function CreateCollectionRow(props: {
  readonly projectPath: string;
  readonly onCreated: (collection: RemoteCollection) => void;
  readonly onCancel: () => void;
}) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const submit = async () => {
    if (name.trim().length === 0) {
      props.onCancel();
      return;
    }
    setBusy(true);
    const made = await createContentCollection(props.projectPath, name);
    setBusy(false);
    if (made.ok) {
      props.onCreated(made.value);
    } else {
      setFailure(translateDescribed(made));
    }
  };
  return (
    <>
      <div className="cms-collection">
        <ContentCollectionIcon size={14} />
        <input
          autoFocus
          value={name}
          disabled={busy}
          placeholder={translate('cmsRemote.collection.name')}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void submit();
            } else if (event.key === 'Escape') {
              props.onCancel();
            }
          }}
        />
      </div>
      <ErrorToast message={failure || undefined} />
    </>
  );
}

function EmptyContent(props: { readonly onCreate: () => void }) {
  const translate = useTranslate();
  return (
    <div className="props-empty">
      <div className="cms-empty-icon" aria-hidden="true">
        <ContentCollectionIcon size={24} />
      </div>
      <h3 className="cms-empty-title">{translate('cmsRemote.collection.noneTitle')}</h3>
      <p>{translate('cmsRemote.collection.noneBody')}</p>
      <div className="cms-empty-action">
        <button className="primary" onClick={props.onCreate}>
          {translate('cmsRemote.collection.new')}
        </button>
      </div>
    </div>
  );
}

// The CMS's name as its row shows it: product names stay as they are, a custom CMS is named in the person's language.
function sourceName(connection: CmsSource, translate: Translator): string {
  switch (connection.kind) {
    case 'sanity':
      // i18n-ignore: Sanity is a product name.
      return 'Sanity';
    case 'payload':
      // i18n-ignore: Payload is a product name.
      return 'Payload';
    case 'custom':
      return translate('cmsRemote.source.custom');
    case 'astro':
      return translate('cmsRemote.source.astro');
    default: {
      const exhaustive: never = connection;
      return exhaustive;
    }
  }
}

/** The key of each document status's name; translated where it is drawn. */
export const STATUS_KEYS: Readonly<Record<RemoteStatus, MessageKey>> = {
  draft: 'cmsRemote.status.draft',
  changed: 'cmsRemote.status.changed',
  published: 'cmsRemote.status.published',
};
