import { useTranslate, useTranslateDescribed, useTranslateRich } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { messageRef, type TypedMessageRef } from '../../../shared/properties/i18n/messageRef';
import { createPanelCache, usePanelData, type PanelData } from '../../lib/usePanelData';
import { assetCache } from './assetListingCache';
import { PanelReadStatus } from '../../ui/PanelReadStatus';
import { SelectableAssetTile } from './AssetSelection';
import { AssetBatchTools, useAssetBatch, convertible, type AssetBatch } from './AssetBatchTools';
import { assetDropLimit } from '../../ipc/editorEnvironment';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getPendingAsset, type AssetRequest } from '../../ui/assetPick';
import type { AssetPanelEntry } from './assetPanelBridge';
import type { Result } from '../../../shared/core/result';
import { pathText } from '../../../shared/core/boundary';
import {
  deleteAsset,
  makeAssetDirectory,
  moveAsset,
  onAssetListingChanged,
  pickUploadAssets,
  readAssetListing,
  renameAsset,
  replaceAsset,
  uploadAssets,
} from './assetPanelBridge';
import { ChevronRightIcon, CompressIcon, CopyIcon, FolderIcon, FolderPlusIcon, TrashIcon, UploadCloudIcon, UploadIcon } from '../../ui/Icons';
import { AssetSources, type SourceNavigation } from './AssetSources';
import { copyLink, localAssetLink } from './assetLinks';
import AssetThumb, { TEXT_EXT, preloadFontPreviews } from '../../ui/AssetThumb';
import MoreMenu from '../../ui/MoreMenu';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { allowDragEffect } from '../../editor/dragState';
import { PICK_HOME, type AssetFile, kindMatches, pickPrompt, buildCrumbs, parentOf, basename, isInPickHome, assetTitle } from './assetPaths';
import type { AssetView } from './assetOrder';
import { GRID_OPTIONS_DEFAULT, GRID_TILE_WIDTH_PX_MIN_EXPANDED, VIEW_METRICS, type GridOptions } from './assetLayout';
import { useAssetViewChoice } from './assetViewPreferences';
import { AssetFooter } from './AssetFooter';
import { AssetItems, type ItemSlot } from './AssetItems';
import { AssetDetail, AssetName, AssetPath, dimensionCacheFor, thumbnailKey, videoSizeRecorder } from './AssetItemParts';
import { PanelSearch } from '../../ui/PanelSearch';
import { isSearching } from './assetSearch';
import type { DimensionCache } from './assetDimensionCache';
import { PanelHeader } from '../../ui/PanelHeader';
import type { PanelExpansion } from '../../lib/panelExpansion';
import { useAssetScopeChoice, type AssetScope, type AssetScopeChoice } from './assetScopePreferences';
import { AssetKindFilterButton, AssetExpandButton, AssetScopeToggle } from './AssetScopeControls';
import { useTruncationNotice, useVisibleAssets } from './useVisibleAssets';
import { FolderOpenIcon } from '../../ui/Icons';

const FILE_DROP_COUNT_MAX = assetDropLimit;
type Toast = (message: string, kind: 'error' | 'success') => void;

export interface AssetUndo {
  readonly label: string;
  readonly labelRef?: TypedMessageRef | undefined;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

interface AssetsPanelProps {
  readonly project: { readonly path: string };
  readonly showToast: Toast;
  readonly onOpenFile?: (file: { readonly rel: string; readonly name: string }) => void;
  readonly pick?: AssetRequest | undefined;
  readonly onPickCancel?: () => void;
  readonly onRecordUndo?: (command: AssetUndo) => void;
  /** The host's toggle for filling the editor (src/lib/panelExpansion.ts); absent where it has none (Studio, a pick). */
  readonly expansion?: PanelExpansion | undefined;
}

interface AssetPanelState {
  readonly listing: PanelData<unknown>;
  readonly refresh: () => Promise<void>;
  readonly batch: AssetBatch;
  readonly entries: readonly AssetPanelEntry[];
  readonly missing: boolean;
  readonly cwd: string;
  readonly setCwd: React.Dispatch<React.SetStateAction<string>>;
  readonly renaming: string | undefined;
  readonly setRenaming: React.Dispatch<React.SetStateAction<string | undefined>>;
  readonly newFolder: boolean;
  readonly setNewFolder: React.Dispatch<React.SetStateAction<boolean>>;
  readonly dragTarget: string | undefined;
  readonly setDragTarget: React.Dispatch<React.SetStateAction<string | undefined>>;
}

export default function AssetsPanel(props: AssetsPanelProps) {
  return (
    <AssetSources
      key={props.project.path}
      projectPath={props.project.path}
      pick={props.pick}
      onPickCancel={props.onPickCancel}
      showToast={props.showToast}
      renderProject={(navigation) => <ProjectAssets {...props} navigation={navigation} />}
    />
  );
}
/** The source switcher that is the panel's heading (AssetSources.tsx). */
type Navigation = SourceNavigation;

function ProjectAssets(props: AssetsPanelProps & { readonly navigation: Navigation }) {
  const state = useAssetPanelState(props);
  const actions = useAssetActions(props, state);
  if (state.missing && state.entries.length === 0) {
    return <MissingAssets navigation={props.navigation} onUpload={() => void actions.pickUpload('')} />;
  }
  return <AssetPanelBody props={props} state={state} actions={actions} />;
}

function useAssetPanelState(props: AssetsPanelProps): AssetPanelState {
  const batch = useAssetBatch(props.project.path, props.showToast);

  // Resolve the preferred folder against the first listing, then preserve navigation.
  const [cwd, setCwd] = useState(() => initialAssetDirectory(props.project.path));
  const [renaming, setRenaming] = useState<string | undefined>(undefined);
  const [newFolder, setNewFolder] = useState(false);
  const [dragTarget, setDragTarget] = useState<string | undefined>(undefined);
  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;
  const { state: listing, refresh } = useAssetListing(props.project.path, cwdRef, setCwd);
  const entries = listing.kind === 'ready' ? listing.value.entries : EMPTY_ENTRIES;
  const missing = listing.kind === 'ready' && listing.value.missing;
  useEffect(() => {
    preloadFontPreviews(entries);
    if (listing.kind === 'ready') {
      if (cwd === '' || entries.some((entry) => entry.isDir && entry.rel === cwd)) {
        assetDirectories.set(props.project.path, cwd);
      }
    }
  }, [entries, listing.kind, cwd, props.project.path]);
  usePickPlacement(props.project.path, props.pick, entries, setCwd);
  return {
    batch,
    listing,
    refresh,
    entries,
    missing,
    cwd,
    setCwd,
    renaming,
    setRenaming,
    newFolder,
    setNewFolder,
    dragTarget,
    setDragTarget,
  };
}

const EMPTY_ENTRIES: readonly AssetPanelEntry[] = [];
const assetDirectories = createPanelCache<string>();
const ASSET_IMAGES = `${PICK_HOME}/images`;
function defaultAssetDirectory(entries: readonly AssetPanelEntry[]): string {
  return firstDirectory(entries, [ASSET_IMAGES, PICK_HOME]);
}
/**
 * Where an upload goes. The folder view uploads into the open folder (none at the top, where only the roots are).
 * The All assets grid has no open folder, so it uploads into the folder the panel last had open, or else the
 * project's image folder, or public/.
 */
export function uploadDirectory(scope: AssetScope, cwd: string, entries: readonly AssetPanelEntry[]): string {
  if (scope === 'folders' || cwd !== '') {
    return cwd;
  }
  return firstDirectory(entries, [ASSET_IMAGES, PICK_HOME, 'public']);
}
function firstDirectory(entries: readonly AssetPanelEntry[], candidates: readonly string[]): string {
  for (const directory of candidates) {
    if (entries.some((entry) => entry.isDir && entry.rel === directory)) {
      return directory;
    }
  }
  return '';
}
function initialAssetDirectory(projectPath: string): string {
  const previous = assetDirectories.get(projectPath);
  if (previous?.kind === 'ready') {
    return previous.value;
  }
  const cached = assetCache.get(projectPath);
  return cached?.kind === 'ready' ? defaultAssetDirectory(cached.value.entries) : ASSET_IMAGES;
}
function useAssetListing(projectPath: string, cwdRef: React.MutableRefObject<string>, setCwd: React.Dispatch<React.SetStateAction<string>>) {
  const read = useCallback(() => readAssetListing(projectPath), [projectPath]);
  const listing = usePanelData(assetCache, projectPath, read, onAssetListingChanged);
  useEffect(() => {
    if (listing.state.kind !== 'ready') {
      return;
    }
    const cwd = cwdRef.current;
    if (cwd && !listing.state.value.entries.some((entry) => entry.isDir && entry.rel === cwd)) {
      setCwd(defaultAssetDirectory(listing.state.value.entries));
    }
  }, [listing.state, cwdRef, setCwd]);
  return listing;
}

function usePickPlacement(
  projectPath: string,
  pick: AssetRequest | undefined,
  entries: readonly AssetPanelEntry[],
  setCwd: React.Dispatch<React.SetStateAction<string>>,
): void {
  const pickKey = pick ? `${projectPath}:${pick.mediaKind}:${pick.current}` : undefined;
  const placedRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!pick) {
      placedRef.current = undefined;
      return;
    }
    if (placedRef.current === pickKey) {
      return;
    }
    if (pick.current.includes('/')) {
      setCwd(parentOf(pick.current));
      placedRef.current = pickKey;
      return;
    }
    if (entries.length === 0) {
      return;
    }
    const hasMatch = entries.some((entry) => !entry.isDir && isInPickHome(entry.rel) && kindMatches(pick.mediaKind, entry.name));
    setCwd(hasMatch ? PICK_HOME : '');
    placedRef.current = pickKey;
  }, [entries, pick, pickKey, setCwd]);
}

interface AssetActions {
  readonly pickUpload: (destinationRel: string) => Promise<void>;
  readonly makeDirectory: (name: string) => Promise<void>;
  readonly commitRename: (entry: AssetPanelEntry, value: string) => void;
  readonly remove: (file: AssetFile) => void;
  readonly replace: (file: AssetFile) => void;
  /** A drop's handler: files from the computer upload, and a dragged asset moves unless `moves` is false (the All assets grid). */
  readonly dropInto: (destinationRel: string, options?: { readonly moves: boolean }) => React.DragEventHandler<HTMLElement>;
  readonly dragOverInto: (destinationRel: string) => React.DragEventHandler<HTMLElement>;
  /** Accepts only files from the computer: the All assets grid takes uploads, never a move. */
  readonly dragOverFiles: (destinationRel: string) => React.DragEventHandler<HTMLElement>;
}

function useAssetActions(props: AssetsPanelProps, state: AssetPanelState): AssetActions {
  const { project, showToast } = props;
  const { cwd, setDragTarget, setRenaming } = state;
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const pickUpload = useCallback(
    async (destinationRel: string): Promise<void> => {
      reportResult(await pickUploadAssets(project.path, destinationRel), showToast);
    },
    [project.path, showToast],
  );
  const makeDirectory = useCallback(
    async (name: string): Promise<void> => {
      reportResult(await makeAssetDirectory(project.path, cwd, name), showToast);
    },
    [cwd, project.path, showToast],
  );
  const move = useAssetMove(props);
  const rename = useAssetRename(props);
  const remove = useAssetRemove(props);
  const commitRename = useCallback(
    (entry: AssetPanelEntry, value: string): void => {
      setRenaming(undefined);
      void rename(entry, value);
    },
    [rename, setRenaming],
  );
  const dropInto = useDropInto(project.path, translate, showToast, setDragTarget, move);
  const dragOverInto = useDragOverInto(setDragTarget, acceptsDrop);
  const dragOverFiles = useDragOverInto(setDragTarget, acceptsFiles);
  const replace = useCallback(
    (file: AssetFile): void => {
      void replaceAsset(project.path, file.rel).then((result) => {
        if (!result.ok) {
          showToast(translateDescribed({ message: result.error, messageRef: result.messageRef }), 'error');
        } else if (result.value) {
          showToast(translate('assets.toast.replaced', { name: file.name }), 'success');
        }
      });
    },
    [project.path, showToast, translate, translateDescribed],
  );
  return { pickUpload, makeDirectory, commitRename, remove, replace, dropInto, dragOverInto, dragOverFiles };
}

function useAssetMove(props: AssetsPanelProps) {
  const { project, showToast, onRecordUndo } = props;
  const translate = useTranslate();
  // Where the moved file or folder is afterwards, or undefined when it did not move (already told).
  const execute = useCallback(
    async (fromRel: string, toDirectoryRel: string): Promise<string | undefined> => {
      const result = await moveAsset(project.path, fromRel, toDirectoryRel);
      if (!result.ok) {
        showToast(result.error, 'error');
        return undefined;
      }
      if (result.value === false) {
        showToast(translate('assets.toast.alreadyGone'), 'error');
        return undefined;
      }
      const name = basename(fromRel);
      return typeof result.value === 'string' ? result.value : toDirectoryRel ? `${toDirectoryRel}/${name}` : name;
    },
    [project.path, showToast, translate],
  );
  const rename = useCallback(
    async (rel: string, newName: string): Promise<boolean> => reportResult(await renameAsset(project.path, rel, newName), showToast),
    [project.path, showToast],
  );
  return useCallback(
    async (fromRel: string, toDirectoryRel: string): Promise<void> => {
      const landed = await execute(fromRel, toDirectoryRel);
      if (landed === undefined) {
        return;
      }
      const fromDirectory = parentOf(fromRel);
      const name = basename(fromRel);
      let movedRel = landed;
      onRecordUndo?.({
        label: translate('assets.undo.move', { name }),
        labelRef: messageRef('assets.undo.move', { name }),
        // Back to its folder, then to its own name, which a move onto a taken name changed and references still use.
        undo: async () => {
          const back = await execute(movedRel, fromDirectory);
          if (back !== undefined && basename(back) !== name) {
            await rename(back, name);
          }
        },
        redo: async () => {
          movedRel = (await execute(fromRel, toDirectoryRel)) ?? movedRel;
        },
      });
    },
    [execute, onRecordUndo, rename, translate],
  );
}

function useAssetRename(props: AssetsPanelProps) {
  const { project, showToast, onRecordUndo } = props;
  const translate = useTranslate();
  const execute = useCallback(
    async (rel: string, newName: string): Promise<boolean> => {
      const result = await renameAsset(project.path, rel, newName);
      return reportResult(result, showToast);
    },
    [project.path, showToast],
  );
  return useCallback(
    async (entry: AssetPanelEntry, value: string): Promise<void> => {
      const clean = value.trim();
      if (!clean || clean === entry.name || !(await execute(entry.rel, clean))) {
        return;
      }
      const directory = parentOf(entry.rel);
      const renamedRel = directory ? `${directory}/${clean}` : clean;
      onRecordUndo?.({
        label: translate('assets.undo.rename', { name: clean }),
        labelRef: messageRef('assets.undo.rename', { name: clean }),
        undo: async () => void (await execute(renamedRel, entry.name)),
        redo: async () => void (await execute(entry.rel, clean)),
      });
    },
    [execute, onRecordUndo, translate],
  );
}

function useAssetRemove(props: AssetsPanelProps) {
  const { project, showToast } = props;
  const translate = useTranslate();
  return useCallback(
    (file: AssetFile): void => {
      void removeAsset(file, project.path, showToast, translate);
    },
    [project.path, showToast, translate],
  );
}

async function removeAsset(file: AssetFile, projectPath: string, showToast: Toast, translate: Translator): Promise<void> {
  const confirmed = await confirmDialog({
    title: translate('assets.delete.title', { name: file.name }),
    body: translate('assets.delete.body', { path: `/${file.rel}` }),
    confirmLabel: translate('assets.delete.action'),
    danger: true,
  });
  if (!confirmed) {
    return;
  }
  const result = await deleteAsset(projectPath, file.rel);
  if (!result.ok) {
    showToast(result.error, 'error');
    return;
  }
  if (!result.value) {
    showToast(translate('assets.toast.nameGone', { name: file.name }), 'error');
  }
}

function useDropInto(
  projectPath: string,
  translate: Translator,
  showToast: Toast,
  setDragTarget: AssetPanelState['setDragTarget'],
  move: (fromRel: string, destinationRel: string) => Promise<void>,
) {
  return useCallback(
    (destinationRel: string, options: { readonly moves: boolean } = { moves: true }): React.DragEventHandler<HTMLElement> =>
      (event): void => {
        event.preventDefault();
        event.stopPropagation();
        setDragTarget(undefined);
        if (!options.moves && !acceptsFiles(event.dataTransfer)) {
          return;
        }
        if (destinationRel === '' && !options.moves) {
          return; // No folder to upload into.
        }
        const payload = dropPayload(event.dataTransfer, translate);
        if (!payload.ok) {
          showToast(payload.error, 'error');
          return;
        }
        if (!payload.value) {
          return;
        }
        if (payload.value.kind === 'asset') {
          if (!options.moves) {
            return;
          }
          if (payload.value.rel === destinationRel || parentOf(payload.value.rel) === destinationRel) {
            return;
          }
          void move(payload.value.rel, destinationRel);
          return;
        }
        void uploadDropped(projectPath, showToast, destinationRel, payload.value.paths);
      },
    [move, projectPath, setDragTarget, showToast, translate],
  );
}

function useDragOverInto(setDragTarget: AssetPanelState['setDragTarget'], accepts: (transfer: DataTransfer) => boolean) {
  return useCallback(
    (destinationRel: string): React.DragEventHandler<HTMLElement> =>
      (event): void => {
        if (accepts(event.dataTransfer)) {
          event.preventDefault();
          event.stopPropagation();
          setDragTarget(destinationRel);
        }
      },
    [setDragTarget, accepts],
  );
}

async function uploadDropped(projectPath: string, showToast: Toast, destinationRel: string, paths: readonly File[]): Promise<void> {
  reportResult(await uploadAssets(projectPath, destinationRel, paths), showToast);
}

type DropPayload = { readonly kind: 'asset'; readonly rel: string } | { readonly kind: 'os'; readonly paths: readonly File[] };

// A drop carrying nothing usable is ok with no payload, not an error.
function dropPayload(transfer: DataTransfer, translate: Translator): Result<DropPayload | undefined, string> {
  const rel = transfer.getData('avb/asset');
  if (rel) {
    try {
      return { ok: true, value: { kind: 'asset', rel: parseAssetRel(rel) } };
    } catch (error: unknown) {
      return { ok: false, error: String(error) };
    }
  }
  if (transfer.files.length > FILE_DROP_COUNT_MAX) {
    return { ok: false, error: translate('assets.drop.limit', { count: FILE_DROP_COUNT_MAX }) };
  }
  const paths = [...transfer.files];
  return paths.length === 0 ? { ok: true, value: undefined } : { ok: true, value: { kind: 'os', paths } };
}

function parseAssetRel(input: string): string {
  const rel = pathText(input);
  if (rel.startsWith('/') || rel.split('/').some((segment) => !segment || segment === '..')) {
    throw new Error('Dropped asset has an invalid relative path.');
  }
  return rel;
}

function acceptsDrop(transfer: DataTransfer): boolean {
  return transfer.types.includes('avb/asset') || transfer.types.includes('Files');
}

function acceptsFiles(transfer: DataTransfer): boolean {
  return transfer.types.includes('Files') && !transfer.types.includes('avb/asset');
}

function reportResult<Value>(result: Result<Value, string>, showToast: Toast): boolean {
  if (!result.ok) {
    showToast(result.error, 'error');
    return false;
  }
  return true;
}

/** How the panel is looking at the project: the remembered scope and type filter, and the room it has. */
interface AssetLook {
  readonly scope: AssetScopeChoice;
  readonly setScope: (next: AssetScopeChoice) => void;
  /** The grid's minimum tile width and folder line, wider when the panel fills the editor. */
  readonly grid: GridOptions;
}

function AssetPanelBody({
  props,
  state,
  actions,
}: {
  readonly props: AssetsPanelProps & { readonly navigation: Navigation };
  readonly state: AssetPanelState;
  readonly actions: AssetActions;
}) {
  const translate = useTranslate();
  // The view, the sort and the scope are read before the first frame, so the panel never draws the default first.
  const [choice, setChoice] = useAssetViewChoice(props.project.path);
  const [scope, setScope] = useAssetScopeChoice(props.project.path);
  // The search text is this panel's alone and is never remembered: a new panel starts on its folder.
  const [query, setQuery] = useState('');
  const searching = isSearching(query);
  const flatScope = scope.scope === 'all';
  const visible = useVisibleAssets({
    projectPath: props.project.path,
    entries: state.entries,
    cwd: state.cwd,
    query,
    pickKind: props.pick?.mediaKind,
    sort: choice.sort,
    scope,
  });
  useTruncationNotice(props.project.path, visible.flat, props.showToast);
  const expanded = props.expansion?.expanded === true;
  const look: AssetLook = {
    scope,
    setScope,
    grid: { tileWidthPxMin: expanded ? GRID_TILE_WIDTH_PX_MIN_EXPANDED : GRID_OPTIONS_DEFAULT.tileWidthPxMin, pathLine: visible.acrossFolders },
  };
  return (
    <div className={`panel-section grow ${expanded ? 'asset-panel-expanded' : ''}`} role="region" aria-label={translate('assets.title')}>
      {(props.pick || !state.batch.selecting) && (
        <AssetHeader
          cwd={state.cwd}
          actions={actions}
          state={state}
          picking={Boolean(props.pick)}
          source={props.navigation.picker}
          scope={scope.scope}
          expansion={props.pick ? undefined : props.expansion}
        />
      )}
      <PickBanner {...(props.pick === undefined ? {} : { pick: props.pick })} {...(props.onPickCancel === undefined ? {} : { onCancel: props.onPickCancel })} />
      {!props.pick && <AssetBatchTools batch={state.batch} files={visible.files} />}
      <div className="asset-search-row">
        <PanelSearch value={query} placeholder={translate('assets.search.placeholder')} onChange={setQuery} />
        <AssetScopeToggle scope={scope.scope} onChange={(next) => setScope({ ...scope, scope: next })} />
      </div>
      {!searching && !flatScope && <AssetBreadcrumbs state={state} actions={actions} />}
      <AssetContents
        props={props}
        state={state}
        actions={actions}
        look={look}
        folders={visible.folders}
        files={visible.files}
        view={choice.view}
        search={{ searching, query, acrossFolders: visible.acrossFolders }}
      />
      <AssetFooter
        choice={choice}
        scope={scope.scope}
        filter={flatScope ? <AssetKindFilterButton kind={scope.kind} onChange={(kind) => setScope({ ...scope, kind })} /> : undefined}
        onChange={setChoice}
      />
    </div>
  );
}

function AssetHeader({
  cwd,
  actions,
  state,
  picking,
  source,
  scope,
  expansion,
}: {
  readonly cwd: string;
  readonly actions: AssetActions;
  readonly state: AssetPanelState;
  readonly picking: boolean;
  /** The source switcher, which is the heading (AssetSources.tsx). */
  readonly source: React.ReactNode;
  readonly scope: AssetScope;
  readonly expansion: PanelExpansion | undefined;
}) {
  const translate = useTranslate();
  const uploadTarget = uploadDirectory(scope, cwd, state.entries);
  return (
    <PanelHeader
      title={source}
      titleClassName="asset-source-heading"
      actions={
        <>
          {!picking && (
            <button
              className="asset-select-link"
              aria-label={translate('assets.header.select')}
              data-tooltip={translate('assets.header.selectTitle')}
              onClick={() => {
                state.batch.setSelected(new Set());
                state.batch.setSelecting(true);
              }}
            >
              {translate('assets.header.select')}
            </button>
          )}
          <button
            className="ghost"
            data-tooltip={newFolderTitle(scope, cwd, translate)}
            aria-label={translate('assets.header.newFolder')}
            disabled={scope === 'all' || !cwd}
            onClick={() => state.setNewFolder(true)}
          >
            <FolderPlusIcon size={14} />
          </button>
          <button
            className="ghost"
            data-tooltip={uploadTitle(scope, uploadTarget, translate)}
            aria-label={translate('assets.header.upload')}
            disabled={!uploadTarget}
            onClick={() => void actions.pickUpload(uploadTarget)}
          >
            <UploadCloudIcon size={14} />
          </button>
          <AssetExpandButton expansion={expansion} />
        </>
      }
    />
  );
}

function newFolderTitle(scope: AssetScope, cwd: string, translate: Translator): string {
  if (scope === 'all') {
    return translate('assets.header.newFolderFlat');
  }
  return cwd ? translate('assets.header.newFolder') : translate('assets.header.openFirst');
}

// The All assets grid names the folder an upload lands in, since no folder is open to say it.
function uploadTitle(scope: AssetScope, target: string, translate: Translator): string {
  if (!target) {
    return translate('assets.header.openFirst');
  }
  return scope === 'all' ? translate('assets.header.uploadTo', { folder: `/${target}` }) : translate('assets.header.upload');
}

// The pick's prompt, with Cancel. Escape cancels too, and leaving the panel ends the pick unanswered (as the Components
// panel's does), so the row that asked never stays marked as being replaced.
function PickBanner({ pick, onCancel }: { readonly pick?: AssetRequest | undefined; readonly onCancel?: () => void }) {
  const translate = useTranslate();
  const picking = pick !== undefined;
  // The host passes a new Cancel each render; the latest is read when it is needed, so a redraw never ends the pick.
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    if (!picking) {
      return undefined;
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        cancel.current?.();
      }
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      // Unmounted while the request is still open: the person left the panel without choosing.
      if (getPendingAsset() !== undefined) {
        cancel.current?.();
      }
    };
  }, [picking]);
  if (!pick) {
    return undefined;
  }
  return (
    <div className="asset-picking" role="status">
      <span>{pick.replacing === undefined ? pickPrompt(pick.mediaKind, translate) : translate('assets.pick.replacing', { name: pick.replacing })}</span>
      <button className="ghost" onClick={onCancel}>
        {translate('ui.cancel')}
      </button>
    </div>
  );
}

function AssetBreadcrumbs({ state, actions }: { readonly state: AssetPanelState; readonly actions: AssetActions }) {
  // The trail starts at "Assets", the source's top (for the project, where
  // public/ and src/ sit): Assets › src › assets, or just Assets at the top.
  const translate = useTranslate();
  const crumbs = useMemo(() => buildCrumbs(state.cwd, translate), [state.cwd, translate]);
  return (
    <div className="asset-crumbs">
      {crumbs.map((crumb, index) => (
        <React.Fragment key={crumb.rel}>
          {index > 0 && (
            <span className="crumb-sep">
              <ChevronRightIcon size={9} />
            </span>
          )}
          <span
            className={`crumb ${index === crumbs.length - 1 ? 'last' : ''} ${state.dragTarget === crumb.rel && state.cwd !== crumb.rel ? 'drop' : ''}`}
            onClick={() => state.setCwd(crumb.rel)}
            onDragOver={actions.dragOverInto(crumb.rel)}
            onDragLeave={() => state.setDragTarget(undefined)}
            onDrop={actions.dropInto(crumb.rel)}
          >
            {crumb.label}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

function AssetContents({
  props,
  state,
  actions,
  look,
  folders,
  files,
  view,
  search,
}: {
  readonly props: AssetsPanelProps;
  readonly state: AssetPanelState;
  readonly actions: AssetActions;
  readonly look: AssetLook;
  readonly folders: readonly AssetPanelEntry[];
  readonly files: readonly AssetFile[];
  readonly view: AssetView;
  readonly search: { readonly searching: boolean; readonly query: string; readonly acrossFolders: boolean };
}) {
  const translate = useTranslate();
  // The body is state, not a ref: the item list measures against it in a layout effect, which runs before this
  // ancestor's ref is attached (AssetItems.tsx, `scroller`). Setting the state re-renders once with the element.
  const [scroller, setScroller] = useState<HTMLDivElement | undefined>(undefined);
  // The search's scroll keeper writes the body's scroll position, so it reads the body through a ref.
  const scrollerRef = useRef<HTMLDivElement | undefined>(undefined);
  const attachScroller = useCallback<React.RefCallback<HTMLDivElement>>((element) => {
    scrollerRef.current = element ?? undefined;
    setScroller(element ?? undefined);
  }, []);
  useSearchScroll(scrollerRef, search);
  const dimensions = dimensionCacheFor(props.project.path);
  const flatScope = look.scope.scope === 'all';
  const showInFolder = useCallback(
    (file: AssetFile): void => {
      state.setCwd(file.parent);
      look.setScope({ ...look.scope, scope: 'folders' });
    },
    [state, look],
  );
  const onItemKey = useCallback(
    (file: AssetFile, event: React.KeyboardEvent<HTMLElement>): boolean =>
      itemKey(file, event.key, { props, state, showInFolder: flatScope ? showInFolder : undefined }),
    [props, state, flatScope, showInFolder],
  );
  // The All assets grid has no folder to drop into: a dragged tile is never moved from it (moving needs a folder
  // to land in, which only the folder view shows), and files from the computer land where an upload would.
  const dropTarget = flatScope ? uploadDirectory('all', state.cwd, state.entries) : state.cwd;
  return (
    <div
      ref={attachScroller}
      className={`panel-body asset-body ${state.dragTarget === dropTarget && dropTarget !== '' ? 'drop' : ''}`}
      onDragOver={flatScope ? actions.dragOverFiles(dropTarget) : actions.dragOverInto(dropTarget)}
      onDragLeave={(event) => {
        if (event.target === event.currentTarget) {
          state.setDragTarget(undefined);
        }
      }}
      onDrop={actions.dropInto(dropTarget, { moves: !flatScope })}
    >
      {state.newFolder && !search.searching && !flatScope && <NewFolderRow state={state} actions={actions} />}
      {folders.map((folder) => (
        <AssetFolder key={folder.rel} folder={folder} state={state} actions={actions} />
      ))}
      <AssetItems
        view={view}
        items={files}
        label={translate('assets.items.label')}
        grid={look.grid}
        scroller={scroller}
        onItemKey={onItemKey}
        renderItem={(file, slot) => (
          <AssetTile
            file={file}
            view={view}
            slot={slot}
            dimensions={dimensions}
            props={props}
            state={state}
            actions={actions}
            showPath={search.acrossFolders}
            onShowInFolder={flatScope ? showInFolder : undefined}
          />
        )}
      />
      <PanelReadStatus state={state.listing} label={translate('assets.listing.label')} layout="assets" retry={state.refresh} />
      {state.listing.kind === 'ready' && folders.length === 0 && files.length === 0 && !state.newFolder && (
        <div className="props-empty">{translate(search.searching || flatScope ? 'assets.search.noMatch' : 'assets.empty')}</div>
      )}
    </div>
  );
}

// A search starts at the top of its results and ends back where the folder was scrolled to. The
// folder's position is noted from scroll events while no search is on (the browser clamps it as the
// results shrink the list, and that clamp must not overwrite it), and put back when the query clears.
function useSearchScroll(scrollerRef: React.MutableRefObject<HTMLElement | undefined>, search: { readonly searching: boolean; readonly query: string }): void {
  const folderScrollTop = useRef(0);
  const searchingRef = useRef(false);
  const wasSearching = useRef(false);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === undefined) {
      return undefined;
    }
    const note = (): void => {
      if (!searchingRef.current) {
        folderScrollTop.current = scroller.scrollTop;
      }
    };
    scroller.addEventListener('scroll', note, { passive: true });
    return () => scroller.removeEventListener('scroll', note);
  }, [scrollerRef]);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    searchingRef.current = search.searching;
    if (scroller !== undefined) {
      if (search.searching) {
        scroller.scrollTop = 0;
      } else if (wasSearching.current) {
        scroller.scrollTop = folderScrollTop.current;
      }
    }
    wasSearching.current = search.searching;
  }, [scrollerRef, search.searching, search.query]);
}

function NewFolderRow({ state, actions }: { readonly state: AssetPanelState; readonly actions: AssetActions }) {
  const translate = useTranslate();
  return (
    <div className="asset-folder">
      <FolderIcon size={14} />
      <input
        autoFocus
        placeholder={translate('assets.folderName')}
        onBlur={(event) => {
          state.setNewFolder(false);
          const name = event.currentTarget.value.trim();
          if (name) {
            void actions.makeDirectory(name);
          }
        }}
        onKeyDown={blurRenameInput}
      />
    </div>
  );
}

function AssetFolder({ folder, state, actions }: { readonly folder: AssetPanelEntry; readonly state: AssetPanelState; readonly actions: AssetActions }) {
  return (
    <div
      className={`asset-folder ${state.dragTarget === folder.rel ? 'drop' : ''}`}
      draggable={state.renaming !== folder.rel}
      onDragStart={(event) => startAssetDrag(event, folder.rel)}
      onDragOver={actions.dragOverInto(folder.rel)}
      onDragLeave={() => state.setDragTarget(undefined)}
      onDrop={actions.dropInto(folder.rel)}
      onClick={() => {
        if (state.renaming !== folder.rel) {
          state.setCwd(folder.rel);
        }
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        state.setRenaming(folder.rel);
      }}
    >
      <FolderIcon size={14} />
      {state.renaming === folder.rel ? (
        <RenameInput entry={folder} onCommit={actions.commitRename} />
      ) : (
        <span className="asset-folder-name">{folder.name}</span>
      )}
      <span className="crumb-sep">
        <ChevronRightIcon size={9} />
      </span>
    </div>
  );
}

// What Enter, Space and F2 do to the focused file: the same as a click on it (pick it, tick it, or open
// a text file), and F2 renames. True when the key did something.
function itemKey(
  file: AssetFile,
  key: string,
  context: { readonly props: AssetsPanelProps; readonly state: AssetPanelState; readonly showInFolder: ((file: AssetFile) => void) | undefined },
): boolean {
  const { props, state } = context;
  if (props.pick) {
    if (key === 'Enter' || key === ' ') {
      props.pick.onPick(file.rel, file);
      return true;
    }
    return false;
  }
  if (state.batch.selecting) {
    if ((key === 'Enter' || key === ' ') && state.batch.progress === undefined) {
      state.batch.toggle(file.rel);
      return true;
    }
    return false;
  }
  if (key === 'F2') {
    state.setRenaming(file.rel);
    return true;
  }
  if (key === ' ' && state.batch.progress === undefined) {
    // Space starts a selection with the focused file, as a tick on it would once Select is on.
    state.batch.setSelected(new Set([file.rel]));
    state.batch.setSelecting(true);
    return true;
  }
  if (key !== 'Enter') {
    return false;
  }
  if (TEXT_EXT.test(file.name)) {
    props.onOpenFile?.({ rel: file.rel, name: file.name });
    return true;
  }
  // In the All assets grid, Enter on a picture opens the folder it lives in.
  if (context.showInFolder !== undefined) {
    context.showInFolder(file);
    return true;
  }
  return false;
}

function AssetTile({
  file,
  view,
  slot,
  dimensions,
  props,
  state,
  actions,
  showPath,
  onShowInFolder,
}: {
  readonly file: AssetFile;
  readonly view: AssetView;
  readonly slot: ItemSlot;
  readonly dimensions: DimensionCache;
  readonly props: AssetsPanelProps;
  readonly state: AssetPanelState;
  readonly actions: AssetActions;
  /** A file from across folders (All assets, a search) names its folder under its name, so equal names can be told apart. */
  readonly showPath: boolean;
  /** The All assets grid's way to the file's folder; absent in the folder view, where the file is already in it. */
  readonly onShowInFolder: ((file: AssetFile) => void) | undefined;
}) {
  const translate = useTranslate();
  if (!props.pick && state.batch.selecting) {
    return <SelectableAssetTile file={file} batch={state.batch} view={view} slot={slot} dimensions={dimensions} showPath={showPath} />;
  }
  const editable = TEXT_EXT.test(file.name);
  return (
    <div
      {...slot}
      className={`asset-tile asset-tile-${view} ${props.pick ? 'pickable' : ''} ${props.pick?.current === file.rel ? 'selected' : ''}`}
      draggable={state.renaming !== file.rel}
      onDragStart={(event) => startAssetDrag(event, file.rel)}
      data-tooltip={assetTitle(file, { editable, picking: Boolean(props.pick) }, translate)}
      onClick={props.pick ? () => props.pick?.onPick(file.rel, file) : undefined}
    >
      <AssetThumb
        file={file}
        className={editable && !props.pick ? 'editable' : ''}
        onImageLoad={videoSizeRecorder(file, dimensions)}
        downscale={{ key: thumbnailKey(file) }}
        onClick={() => {
          if (!props.pick && editable) {
            props.onOpenFile?.({ rel: file.rel, name: file.name });
          }
        }}
      />
      <div className="asset-tile-text">
        {state.renaming === file.rel ? (
          <RenameInput entry={file} onCommit={actions.commitRename} />
        ) : (
          <AssetName name={file.name} tailChars={VIEW_METRICS[view].nameTailChars} onDoubleClick={() => state.setRenaming(file.rel)} />
        )}
        {showPath && <AssetPath file={file} title={onShowInFolder === undefined ? undefined : translate('assets.flat.pathTitle', { path: `/${file.rel}` })} />}
        {view === 'list' && <AssetDetail file={file} cache={dimensions} />}
      </div>
      {!props.pick && (
        <MoreMenu
          className="asset-tile-menu"
          title={translate('assets.tile.options', { name: file.name })}
          items={[
            {
              label: translate('assets.tile.copyLink'),
              icon: <CopyIcon size={13} />,
              onSelect: () => void copyLink(localAssetLink(file.rel), translate, props.showToast),
            },
            ...(onShowInFolder === undefined
              ? []
              : [{ label: translate('assets.tile.showInFolder'), icon: <FolderOpenIcon size={13} />, onSelect: () => onShowInFolder(file) }]),
            ...(convertible(file) ? conversionMenu(file, state.batch, translate) : []),
            { label: translate('assets.tile.replace'), icon: <UploadIcon size={13} />, onSelect: () => actions.replace(file) },
            {
              label: translate('assets.delete.action'),
              icon: <TrashIcon size={13} />,
              danger: true,
              onSelect: () => actions.remove(file),
            },
          ]}
        />
      )}
    </div>
  );
}

function MissingAssets({ navigation, onUpload }: { readonly navigation: Navigation; readonly onUpload: () => void }) {
  const translate = useTranslate();
  const translateRich = useTranslateRich();
  return (
    <div className="panel-section grow" role="region" aria-label={translate('assets.title')}>
      <PanelHeader title={navigation.picker} titleClassName="asset-source-heading" />
      <div className="props-empty">
        {translateRich('assets.missing.message', { folder: <code>public/</code> })}
        <div style={{ marginTop: 10 }}>
          <button className="primary" onClick={onUpload}>
            {translate('assets.missing.upload')}
          </button>
        </div>
      </div>
    </div>
  );
}

function RenameInput({ entry, onCommit }: { readonly entry: AssetPanelEntry; readonly onCommit: (entry: AssetPanelEntry, value: string) => void }) {
  const [value, setValue] = useState(entry.name);
  return (
    <input
      autoFocus
      value={value}
      spellCheck={false}
      onFocus={(event) => {
        const dot = entry.isDir ? -1 : entry.name.lastIndexOf('.');
        event.currentTarget.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
      }}
      onChange={(event) => setValue(event.currentTarget.value)}
      onBlur={() => onCommit(entry, value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') {
          setValue(entry.name);
          onCommit(entry, entry.name);
        }
      }}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

function startAssetDrag(event: React.DragEvent<HTMLElement>, rel: string): void {
  event.dataTransfer.setData('avb/asset', rel);
  allowDragEffect(event.dataTransfer, 'move');
}

function blurRenameInput(event: React.KeyboardEvent<HTMLInputElement>): void {
  if (event.key === 'Enter') {
    event.currentTarget.blur();
  }
  if (event.key === 'Escape') {
    clearInput(event.currentTarget);
    event.currentTarget.blur();
  }
}

// An uncontrolled input's text is the element's own state, cleared in place.
function clearInput(inputElement: HTMLInputElement): void {
  inputElement.value = '';
}

function conversionMenu(file: AssetFile, batch: AssetBatch, translate: Translator) {
  return [{ label: translate('assets.tile.compress'), icon: <CompressIcon size={13} />, onSelect: () => batch.setCompression([file]) }];
}
