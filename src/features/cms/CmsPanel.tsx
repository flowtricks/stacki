import { usePanelData, type PanelData } from '../../lib/usePanelData';
import { PanelReadStatus } from '../../ui/PanelReadStatus';
import { cmsTransport } from '../../ipc/editorEnvironment';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Collection } from './cmsSchema';
import type { CmsPanelContent, CmsPanelFile } from './cmsPanelBridge';
import { collectionHasContent, collectionOf } from './cmsSchema';
import { createCmsCollection } from './cmsPanelBridge';
import { cmsCache, keptCmsConnections, readCmsCatalog } from './cmsCatalog';
import { assert } from '../../../shared/core/assert';
import { ChevronRightIcon, CmsIcon, FolderDefaultIcon, GearIcon, PagePanelIcon, PlusIcon } from '../../ui/Icons';
import { listCmsConnections } from '../../ipc/cmsConnectionsBridge';
import type { CmsConnection } from '../../../shared/properties/cmsConnections';
import { ASTRO_CONTENT_ID, ASTRO_CONTENT_SOURCE, type CmsSource } from '../../../shared/properties/astroContent';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { RemoteCmsBrowser } from './RemoteCmsBrowser';
import { prefetchConnection } from './remoteCmsCache';
import { ConnectionLogo, type RemoteCmsSelection } from './remoteCmsShared';
import { PanelHeader } from '../../ui/PanelHeader';
import { FileTypeIcon } from '../../ui/ElementIcons';
import type { RecordSourceUndo } from './sources/sourceUndo';

interface CmsPanelProps {
  readonly project: { readonly path: string };
  readonly selectedRel: string | undefined;
  readonly selectedContent: string | undefined;
  readonly currentFile: string | undefined;
  readonly refreshKey: string | number;
  readonly onSelect: (rel: string | undefined) => void;
  readonly onSelectContent: (name: string | undefined) => void;
  /** The connected-CMS document open in the main view, if any. A host with no
   *  connected CMS (Studio, for now) leaves both out. */
  readonly selectedRemote?: RemoteCmsSelection | undefined;
  readonly onSelectRemote?: ((selection: RemoteCmsSelection | undefined) => void) | undefined;
  readonly onOpenSettings: (rel: string) => void;
  /** Where a host without an app Settings window (Studio) adds a connection. */
  readonly onConnect?: (() => void) | undefined;
  readonly showToast: (message: string, kind: 'error') => void;
  /**
   * Opens a data file's settings (its variables, and adding one) in the main
   * view, as a collection's gear opens its settings. A host that leaves it out
   * (Studio, for now) shows no gear on file rows.
   */
  readonly onOpenFileSettings?: ((file: CmsFileSettingsTarget) => void) | undefined;
  /** The person moved to another place in the list (a group, a CMS, back): open file settings close. */
  readonly onNavigate?: (() => void) | undefined;
  /** The app's undo history, for a CMS source added from the panel; a host that keeps none leaves it out. */
  readonly onRecordUndo?: RecordSourceUndo | undefined;
  /** Opens a project file in the code view (a content config written as code); absent where the host has none. */
  readonly onOpenFile?: ((path: string) => void) | undefined;
  /** A CMS the host found in the site's own files with no connection yet (Desktop: Sanity); absent where the host finds none. */
  readonly detectedSource?: DetectedCmsSource | undefined;
}

/**
 * A CMS the site already uses, shown before it is connected: its row among the connections, and what opens in
 * the panel's place when the row is clicked. The host supplies both (Desktop's is sanitySite/SanitySiteSource.tsx),
 * so a host without detection carries none of it. A saved connection of the same CMS wins: the row hides itself.
 */
export interface DetectedCmsSource {
  readonly row: (input: { readonly projectPath: string; readonly connections: readonly CmsConnection[]; readonly onOpen: () => void }) => React.ReactNode;
  /** `onConnected`: a connection was saved, so the panel reads its connections again and shows it. */
  readonly browser: (input: { readonly projectPath: string; readonly onClose: () => void; readonly onConnected: () => void }) => React.ReactNode;
}

/** The data file whose settings open: `consts.ts`, `pages/about.astro`, under src/. */
export interface CmsFileSettingsTarget {
  readonly fileRel: string;
  readonly label: string;
}

interface CollectionGroup {
  readonly key: string;
  readonly kind: 'file' | 'folder';
  readonly label: string;
  readonly path: string;
  readonly items: readonly Collection[];
  readonly current: boolean;
  readonly badge: 'this page' | 'open' | undefined;
}

interface CmsPanelData {
  readonly state: PanelData<unknown>;
  readonly files: readonly CmsPanelFile[];
  readonly content: CmsPanelContent;
  readonly refresh: () => Promise<void>;
}

const EMPTY_CONTENT: CmsPanelContent = {
  collections: [],
  covered: { files: [], dirs: [] },
};

export default function CmsPanel(props: CmsPanelProps) {
  // A different project must not inherit the previous project's open folder.
  return <ProjectCmsPanel key={props.project.path} {...props} />;
}

function ProjectCmsPanel(props: CmsPanelProps) {
  // A connection saved from the detected CMS's browser reads the list again, as a refresh from the app does.
  const [connected, setConnected] = useState(0);
  const connections = useCmsConnections(props.project.path, `${props.refreshKey}:${connected}`);
  const [detectedOpen, setDetectedOpen] = useState(false);
  const [remote, setRemote] = useState<CmsSource | undefined>(props.selectedRemote?.connection);
  // A selection made from outside the panel (a data picker's "Edit services in Content Collections") can name another
  // source than the one shown: the list follows it in the same render, so the open collection is highlighted at once.
  const [seen, setSeen] = useState(props.selectedRemote);
  if (props.selectedRemote !== seen) {
    setSeen(props.selectedRemote);
    const asked = props.selectedRemote?.connection;
    if (asked !== undefined) {
      if (asked.id !== remote?.id) {
        setRemote(asked);
      }
    }
  }
  const detected = props.detectedSource;
  if (detected !== undefined && detectedOpen && remote === undefined) {
    return detected.browser({
      projectPath: props.project.path,
      onClose: () => setDetectedOpen(false),
      onConnected: () => {
        setDetectedOpen(false);
        setConnected((count) => count + 1);
      },
    });
  }
  if (remote) {
    return (
      <RemoteCmsBrowser
        projectPath={props.project.path}
        connection={remote}
        selected={props.selectedRemote}
        onOpen={props.onSelectRemote ?? (() => undefined)}
        onClose={() => setRemote(undefined)}
        onRecordUndo={props.onRecordUndo}
        onOpenFile={props.onOpenFile}
      />
    );
  }
  // Moving to a connected CMS, or to the project's content collections, closes
  // whatever local collection was open beside it.
  const openRemote = (source: CmsSource) => {
    props.onNavigate?.();
    props.onSelect(undefined);
    props.onSelectContent(undefined);
    setRemote(source);
  };
  const openDetected = () => {
    props.onNavigate?.();
    props.onSelect(undefined);
    props.onSelectContent(undefined);
    setDetectedOpen(true);
  };
  return <LocalCmsPanel {...props} connections={connections} onOpenRemote={openRemote} onOpenDetected={openDetected} />;
}

function LocalCmsPanel(
  props: CmsPanelProps & {
    readonly connections: readonly CmsConnection[];
    readonly onOpenRemote: (source: CmsSource) => void;
    readonly onOpenDetected: () => void;
  },
) {
  const translate = useTranslate();
  const { files, content, refresh, state } = useCmsPanelData(props.project.path, props.refreshKey);
  const [creating, setCreating] = useState(false);
  const collections = useMemo(() => visibleCollections(files, content), [files, content]);
  // The first frame opens the group the selected collection is in: opening it from
  // an effect drew the group list for a frame and then swapped in the group.
  const [openKey, setOpenKey] = useState<string | undefined>(() => selectedGroupKey(props.selectedRel, collections));
  const groups = useMemo(() => collectionGroups(collections, props.currentFile), [collections, props.currentFile]);
  useSelectedGroup(props.selectedRel, openKey, collections, setOpenKey);
  const open = openKey === undefined ? undefined : groups.find((group) => group.key === openKey);
  const create = useCreateCollection(props, setCreating, setOpenKey, refresh);
  const onOpenFileSettings = props.onOpenFileSettings;
  return (
    <div className="panel-section grow">
      <CmsPanelHeader
        open={open}
        openKey={openKey}
        onBack={() => {
          props.onNavigate?.();
          closeGroup(props, setOpenKey);
        }}
        onCreate={() => setCreating(true)}
        onConnect={props.onConnect}
      />
      <div className="panel-body">
        {creating && <CreateRow onCreate={create} />}
        {!open && (
          <>
            <ConnectionRows connections={props.connections} content={content} onOpen={props.onOpenRemote} />
            {props.detectedSource?.row({ projectPath: props.project.path, connections: props.connections, onOpen: props.onOpenDetected })}
            <GroupList
              groups={groups}
              selectedRel={props.selectedRel}
              onOpen={(key) => {
                props.onNavigate?.();
                openGroup(groups, key, { select: props.onSelect, open: setOpenKey });
              }}
              onSettings={
                onOpenFileSettings === undefined
                  ? undefined
                  : (group) => {
                      // A file's key is its path under src/.
                      assert(group.kind === 'file', 'CmsPanel: only a file has file settings');
                      onOpenFileSettings({ fileRel: group.key, label: group.label });
                    }
              }
            />
          </>
        )}
        {open && <JsonCollectionList collections={open.items} selected={props.selectedRel} onSelect={props.onSelect} onOpenSettings={props.onOpenSettings} />}
        {/* The content collections' row is always there, so the panel is never empty. */}
        <PanelReadStatus state={state} label={translate('cms.panel.collections')} retry={refresh} />
      </div>
    </div>
  );
}

const EMPTY_FILES: readonly CmsPanelFile[] = [];
function useCmsPanelData(projectPath: string, refreshKey: string | number): CmsPanelData {
  const read = useCallback(() => readCmsCatalog(projectPath), [projectPath]);
  const { state, refresh } = usePanelData(cmsCache, projectPath, read, cmsTransport.onCmsChanged);
  // The hook already loads once; only later external refresh keys request another read.
  const previous = useRef(refreshKey);
  useEffect(() => {
    if (previous.current !== refreshKey) {
      previous.current = refreshKey;
      void refresh();
    }
  }, [refresh, refreshKey]);
  return {
    state,
    files: state.kind === 'ready' ? state.value.files : EMPTY_FILES,
    content: state.kind === 'ready' ? state.value.content : EMPTY_CONTENT,
    refresh,
  };
}
function useCreateCollection(
  props: CmsPanelProps,
  setCreating: React.Dispatch<React.SetStateAction<boolean>>,
  setOpenKey: React.Dispatch<React.SetStateAction<string | undefined>>,
  refresh: () => Promise<void>,
): (name: string) => Promise<void> {
  return useCallback(
    async (name: string): Promise<void> => {
      setCreating(false);
      if (name.trim().length === 0) {
        return;
      }
      const result = await createCmsCollection(props.project.path, name);
      if (!result.ok) {
        props.showToast(result.error, 'error');
        return;
      }
      await refresh();
      setOpenKey(groupIdentity(result.value.rel, directoryOf(result.value.rel)).key);
      props.onSelect(result.value.rel);
    },
    [props, refresh, setCreating, setOpenKey],
  );
}

function useSelectedGroup(
  selectedRel: string | undefined,
  openKey: string | undefined,
  collections: readonly Collection[],
  setOpenKey: React.Dispatch<React.SetStateAction<string | undefined>>,
): void {
  useEffect(() => {
    if (openKey !== undefined) {
      return;
    }
    // Collections that arrive after the first frame (nothing was cached) open the same way.
    const key = selectedGroupKey(selectedRel, collections);
    if (key !== undefined) {
      setOpenKey(key);
    }
  }, [collections, openKey, selectedRel, setOpenKey]);
}

/** The group to open for the selected collection; undefined when it is alone in its group, whose row already opened it. */
export function selectedGroupKey(selectedRel: string | undefined, collections: readonly Collection[]): string | undefined {
  if (selectedRel === undefined) {
    return undefined;
  }
  const selected = collections.find((collection) => collection.rel === selectedRel);
  if (!selected) {
    return undefined;
  }
  const key = groupIdentity(selected.rel, selected.dir).key;
  const siblings = collections.filter((collection) => groupIdentity(collection.rel, collection.dir).key === key);
  assert(siblings.includes(selected), 'selectedGroupKey: the selected collection is in its own group');
  return siblings.length > 1 ? key : undefined;
}

function visibleCollections(files: readonly CmsPanelFile[], content: CmsPanelContent): readonly Collection[] {
  return files
    .filter((file) => !ownedByContent(file.rel.split('#')[0] ?? '', content.covered))
    .map(collectionOf)
    .filter(collectionHasContent);
}

function ownedByContent(rel: string, covered: CmsPanelContent['covered']): boolean {
  if (covered.files.includes(`src/${rel}`)) {
    return true;
  }
  return covered.dirs.some((directory) => `src/${rel}`.startsWith(`${directory}/`));
}

function collectionGroups(collections: readonly Collection[], currentFile: string | undefined): readonly CollectionGroup[] {
  const mutableGroups = new Map<string, { readonly identity: GroupIdentity; items: Collection[] }>();
  for (const collection of collections) {
    const identity = groupIdentity(collection.rel, collection.dir);
    if (identity.key.toLowerCase().endsWith('.astro') && identity.key !== currentFile) {
      continue;
    }
    const existing = mutableGroups.get(identity.key);
    if (existing) {
      existing.items.push(collection);
    } else {
      mutableGroups.set(identity.key, { identity, items: [collection] });
    }
  }
  return Array.from(mutableGroups.values(), ({ identity, items }) => {
    const current = currentFile !== undefined && identity.key === currentFile;
    const badge: CollectionGroup['badge'] = current ? (identity.key.startsWith('pages/') ? 'this page' : 'open') : undefined;
    return {
      ...identity,
      items,
      current,
      badge,
    };
  }).sort((left, right) => Number(right.current) - Number(left.current));
}

interface GroupIdentity {
  readonly key: string;
  readonly kind: 'file' | 'folder';
  readonly label: string;
  readonly path: string;
}

function groupIdentity(rel: string, directory: string): GroupIdentity {
  if (rel.includes('#')) {
    const base = directory.split('/').at(-1) ?? directory;
    return {
      key: directory,
      kind: 'file',
      label: base.charAt(0).toUpperCase() + base.slice(1),
      path: `src/${directory}`,
    };
  }
  return {
    key: directory,
    kind: 'folder',
    label: directory ? (directory.split('/').at(-1) ?? directory) : 'src',
    path: directory ? `src/${directory}` : 'src',
  };
}

function directoryOf(rel: string): string {
  return rel.split('/').slice(0, -1).join('/');
}

// A file or folder with one collection has nothing to choose between: its row
// opens that collection, and the panel stays on the list of groups.
function openGroup(
  groups: readonly CollectionGroup[],
  key: string,
  to: {
    readonly select: (rel: string | undefined) => void;
    readonly open: (key: string) => void;
  },
): void {
  const group = groups.find((entry) => entry.key === key);
  const only = group?.items.length === 1 ? group.items[0] : undefined;
  if (only) {
    to.select(only.rel);
  } else {
    to.open(key);
  }
}

function closeGroup(props: Pick<CmsPanelProps, 'onSelect' | 'onSelectContent'>, setOpenKey: React.Dispatch<React.SetStateAction<string | undefined>>): void {
  setOpenKey(undefined);
  props.onSelect(undefined);
  props.onSelectContent(undefined);
}

// The project's connected CMSs (Settings → CMS connections), read with the panel.
// A failure leaves them out rather than hiding the project's own collections.
// The last list read (or the app's prefetch, cmsCatalog.ts) shows at once on the
// next open, so the connection rows never push the collections down after the
// first frame; and each Sanity connection's collections and their items are read
// ahead, so opening one shows them at once.

function useCmsConnections(projectPath: string, refreshKey: string | number) {
  const [connections, setConnections] = useState<readonly CmsConnection[]>(() => {
    const kept = keptCmsConnections.get(projectPath);
    return kept?.kind === 'ready' ? kept.value : [];
  });
  useEffect(() => {
    let active = true;
    // Read ahead now, and again when the network returns after being offline.
    let sanity: readonly CmsConnection[] = [];
    const readAhead = () => {
      for (const connection of sanity) {
        prefetchConnection(projectPath, connection.id);
      }
    };
    window.addEventListener('online', readAhead);
    listCmsConnections(projectPath).then(
      (list) => {
        keptCmsConnections.set(projectPath, list.connections);
        sanity = list.connections.filter((connection) => connection.kind === 'sanity');
        readAhead();
        // The content collections are read ahead too: their config loads in a child process.
        prefetchConnection(projectPath, ASTRO_CONTENT_ID);
        if (active) {
          setConnections(list.connections);
        }
      },
      () => active && setConnections([]),
    );
    return () => {
      active = false;
      window.removeEventListener('online', readAhead);
    };
  }, [projectPath, refreshKey]);
  return connections;
}

// Each saved connection by its CMS's name, then the project's own Astro content
// collections, always: they open the same browser, and an empty one offers to
// create the first collection.
function ConnectionRows(props: {
  readonly connections: readonly CmsConnection[];
  readonly content: CmsPanelContent;
  readonly onOpen: (source: CmsSource) => void;
}) {
  const translate = useTranslate();
  return (
    <>
      {props.connections.map((connection) => (
        <GroupRow
          key={connection.id}
          label={connectionKindLabel(connection.kind, translate)}
          title={connection.label}
          onClick={() => props.onOpen(connection)}
          icon={<ConnectionLogo kind={connection.kind} />}
        />
      ))}
      <GroupRow
        label={translate('cms.panel.contentCollections')}
        title={props.content.configPath ? translate('cms.panel.declaredIn', { path: props.content.configPath }) : translate('cms.panel.astroContent')}
        onClick={() => props.onOpen(ASTRO_CONTENT_SOURCE)}
        icon={<ConnectionLogo kind="astro" />}
      />
    </>
  );
}

// The CMS products are brand names and stay as written; only the generic kind is words.
function connectionKindLabel(kind: CmsConnection['kind'], translate: Translator): string {
  switch (kind) {
    case 'sanity':
      // i18n-ignore: Sanity is a product name.
      return 'Sanity';
    case 'payload':
      // i18n-ignore: Payload is a product name.
      return 'Payload';
    case 'custom':
      return translate('cms.panel.kindCustom');
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function CmsPanelHeader({
  open,
  openKey,
  onBack,
  onCreate,
  onConnect,
}: {
  readonly open: CollectionGroup | undefined;
  readonly openKey: string | undefined;
  readonly onBack: () => void;
  readonly onCreate: () => void;
  /** Where the host adds a CMS connection (Settings, or Studio's dialog). */
  readonly onConnect: (() => void) | undefined;
}) {
  const translate = useTranslate();
  const title = open?.label ?? translate('cms.panel.title');
  // At the top level the + connects a CMS; inside a folder it adds a collection there.
  const connect = openKey === undefined ? onConnect : undefined;
  return (
    <PanelHeader
      title={title}
      titleHint={open?.path}
      back={open ? { label: translate('cms.panel.back'), onBack } : undefined}
      actions={
        connect ? (
          <button className="ghost" data-tooltip={translate('cms.panel.connect')} aria-label={translate('cms.panel.connect')} onClick={connect}>
            <PlusIcon size={14} />
          </button>
        ) : (
          <button className="ghost" data-tooltip={translate('cms.panel.newCollection')} aria-label={translate('cms.panel.newCollection')} onClick={onCreate}>
            <PlusIcon size={14} />
          </button>
        )
      }
    />
  );
}

function CreateRow({ onCreate }: { readonly onCreate: (name: string) => Promise<void> }) {
  const translate = useTranslate();
  return (
    <div className="cms-collection">
      <CmsIcon size={14} />
      <input
        autoFocus
        placeholder={translate('cms.panel.collectionName')}
        onBlur={(event) => void onCreate(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setInputText(event.currentTarget, '');
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

// An uncontrolled input's text is the element's own state, set in place.
function setInputText(inputElement: HTMLInputElement, text: string): void {
  inputElement.value = text;
}

function GroupList({
  groups,
  selectedRel,
  onOpen,
  onSettings,
}: {
  readonly groups: readonly CollectionGroup[];
  readonly selectedRel: string | undefined;
  readonly onOpen: (key: string) => void;
  /** Opens a data file's settings; absent, file rows carry no gear. */
  readonly onSettings: ((group: CollectionGroup) => void) | undefined;
}) {
  return (
    <>
      {groups.map((group) => (
        <GroupRow
          key={group.key}
          label={group.label}
          title={group.path}
          badge={group.badge}
          selected={group.items.some((item) => item.rel === selectedRel)}
          onClick={() => onOpen(group.key)}
          onSettings={group.kind === 'file' && onSettings !== undefined ? () => onSettings(group) : undefined}
          icon={groupIcon(group)}
        />
      ))}
    </>
  );
}

// A page's data source wears the Pages icon (the rail's); any other file its type's, a folder its folder.
function groupIcon(group: CollectionGroup): React.ReactNode {
  if (group.kind === 'folder') {
    return <FolderDefaultIcon size={14} />;
  }
  if (group.key.startsWith('pages/') && group.key.toLowerCase().endsWith('.astro')) {
    return <PagePanelIcon size={14} />;
  }
  return <FileTypeIcon name={group.path} />;
}

function GroupRow({
  label,
  title,
  badge,
  selected,
  onClick,
  onSettings,
  icon,
}: {
  readonly label: string;
  readonly title?: string | undefined;
  readonly badge?: CollectionGroup['badge'];
  /** Its collection is the one open: the row reads as the current place. */
  readonly selected?: boolean | undefined;
  readonly onClick: () => void;
  /** A data file's gear, in the place and look of a collection's (JsonCollectionList). */
  readonly onSettings?: (() => void) | undefined;
  readonly icon: React.ReactNode;
}) {
  const translate = useTranslate();
  return (
    <div className={`cms-collection ${selected ? 'on' : ''}`} onClick={onClick} data-tooltip={title}>
      {icon}
      <span className="cms-collection-name">{label}</span>
      {badge && <span className="badge">{badge === 'this page' ? translate('cms.panel.badgeThisPage') : translate('cms.panel.badgeOpen')}</span>}
      {/* On hover or focus a file's settings take the arrow's place, in a slot of fixed width. */}
      <span className="cms-collection-end">
        <span className="cms-collection-chevron">
          <ChevronRightIcon size={10} />
        </span>
        {onSettings !== undefined && (
          <button
            type="button"
            className="ghost cms-collection-settings"
            data-tooltip={translate('cms.panel.fileSettings')}
            aria-label={translate('cms.panel.fileSettings')}
            onClick={(event) => {
              event.stopPropagation();
              onSettings();
            }}
          >
            <GearIcon size={13} />
          </button>
        )}
      </span>
    </div>
  );
}

function JsonCollectionList({
  collections,
  selected,
  onSelect,
  onOpenSettings,
}: {
  readonly collections: readonly Collection[];
  readonly selected: string | undefined;
  readonly onSelect: (rel: string | undefined) => void;
  readonly onOpenSettings: (rel: string) => void;
}) {
  const translate = useTranslate();
  return collections.map((collection) => (
    <div
      key={collection.rel}
      className={collectionClass({
        selected: collection.rel === selected,
        broken: collection.error !== undefined,
      })}
      onClick={() => onSelect(collection.rel)}
      data-tooltip={`src/${collection.rel}`}
    >
      <CmsIcon size={14} />
      <span className="cms-collection-name">{collection.label}</span>
      <span className="cms-collection-count">{jsonItemCount(collection, translate)}</span>
      {/* On hover or focus the settings take the arrow's place, in a slot of fixed width. */}
      <span className="cms-collection-end">
        <span className="cms-collection-chevron">
          <ChevronRightIcon size={10} />
        </span>
        <button
          type="button"
          className="ghost cms-collection-settings"
          data-tooltip={translate('cms.panel.collectionSettings')}
          aria-label={translate('cms.panel.collectionSettings')}
          onClick={(event) => {
            event.stopPropagation();
            if (collection.error === undefined) {
              onOpenSettings(collection.rel);
            }
          }}
          disabled={collection.error !== undefined}
        >
          <GearIcon size={13} />
        </button>
      </span>
    </div>
  ));
}

function collectionClass(state: { readonly selected: boolean; readonly broken: boolean }): string {
  return `cms-collection ${state.selected ? 'on' : ''} ${state.broken ? 'broken' : ''}`;
}

function jsonItemCount(collection: Collection, translate: Translator): string {
  if (collection.error !== undefined) {
    return translate('cms.collection.unreadable');
  }
  return translate('cms.itemCount', { count: collection.single ? 1 : collection.items.length });
}
