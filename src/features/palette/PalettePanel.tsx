import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import type { TrailingSlash } from '../../editor/pageState';
import type { ComponentUsageFile } from './paletteModel';
import type { ComponentCreateOptions, ComponentCreationSource, UsageAnchor, UsagePopup } from './PaletteDialogs';
import { cleanError } from '../../lib/cleanError';
import { allowDragEffect, clearDrag, setDrag } from '../../editor/dragState';
import { rankInsertItems } from '../../lib/insertRank';
import { ComponentPreviewPopup } from './ComponentPreviewPopup';
import { searchHidden, useOfferedComponents } from './componentVisibility';
import type { PaletteRoleRules } from './componentRolesMenu';
import type { ManagedItem, PaletteManagement, RenameHost } from './paletteManagement';
import { PaletteRowMenu } from './PaletteRowMenu';
import type { MenuEntry } from '../../ui/Menu';
import { rolesSubmenu } from './componentRolesMenu';
import { componentRuleFile } from '../../../shared/properties/componentAccess';
import { groupPaletteComponents, parseComponentUsage, prettyComponentName } from './paletteModel';
import {
  CanvasIcon,
  CopyIcon,
  ElementComponentIcon,
  GearIcon,
  LayoutIcon,
  MoveFolderIcon,
  PencilIcon,
  PlusIcon,
  TargetIcon,
  TrashIcon,
  UsersIcon,
} from '../../ui/Icons';
import { PanelSearch } from '../../ui/PanelSearch';
import { RenameComponentDialog } from './RenameComponentDialog';
import type { RenameCandidate } from './renameAvailability';
import { DEFAULT_PROJECT_FOLDERS } from '../../../shared/properties/projectFolders';
import { CreateComponentModal, InstancesPopup } from './PaletteDialogs';
import { currentDesktopPlatform, shortcutLabel } from '../../lib/shortcutLabel';
import { useDelayedTooltip } from '../../ui/delayedTooltip';
import FittedTooltip from '../../ui/FittedTooltip';
import { can } from '../../../shared/properties/projectRoles';
import { useCurrentRole } from '../../lib/useCurrentRole';
import { useScrolledSlice } from '../../ui/growingSlice';
import type { RoleView } from '../../../shared/properties/projectRoles';
import { currentRole } from '../../lib/currentRole';
import { useTranslate, useTranslateDescribed, useTranslateRich } from '../../lib/i18n/useTranslate';
import { PanelHeader } from '../../ui/PanelHeader';
import { answerComponentRequest, type ComponentRequest } from '../../ui/componentPick';
import { ComponentPickBanner, pickableFile, useComponentPick } from './ComponentPickBanner';

interface PalettePanelProps {
  readonly components: readonly ScanComponent[];
  /** The project's roles and how to change one's hidden components; the rows' "…" menu offers a Roles submenu with it. Absent: no menu. */
  readonly roleRules?: PaletteRoleRules | undefined;
  /** Open settings, duplicate and delete for the "…" menu. Absent (Studio): those rows are left out. */
  readonly management?: PaletteManagement | undefined;
  readonly devUrl: string | undefined;
  readonly resolvePreviewURL?: (url: string) => Promise<string>;
  readonly trailingSlash: TrailingSlash;
  readonly onInsert: (name: string) => void;
  readonly onDragBegin?: () => void;
  /** `folder` is below the first component folder, `''` for that folder itself (CreateComponentModal). */
  readonly onCreateComponent: (name: string, options: ComponentCreateOptions) => void;
  readonly onUsage?: (component: ScanComponent) => Promise<unknown>;
  readonly onOpenUsage?: (file: ComponentUsageFile) => void;
  readonly pageInstances?: (name: string) => readonly { readonly id: string }[];
  readonly onSelectInstance?: (id: string) => void;
  readonly createFrom: ComponentCreationSource;
  readonly createRequest?: number;
  /** The component canvas, for the "…" menu's Open canvas. Absent (Studio, for now): the row is left out. */
  readonly canvas?: PaletteCanvas | undefined;
}

/** What the "…" menu needs of the component canvas: whether it can open on a component, and opening it. */
export interface PaletteCanvas {
  readonly canOpen: (component: ScanComponent) => boolean;
  readonly open: (component: ScanComponent) => void;
}

interface Point {
  readonly left: number;
  readonly top: number;
}

export default function PalettePanel(props: PalettePanelProps) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<RenameRequest | undefined>(undefined);
  const tooltip = useDelayedTooltip();
  const preview = useComponentPreview();
  const usage = useUsagePopup(props.onUsage, preview.cancel);
  const usageRef = useRef<HTMLDivElement>(null);
  useCreateRequest(props.createRequest ?? 0, props.createFrom, setCreating);
  // The panel is the manual way to add, so it lists what this role may add by hand, an admin's search-hidden ones too, and
  // its own box only narrows that list. A new component's name is still checked against every component (PalettePopups).
  const offered = useOfferedComponents('browse', props.components);
  // While a Switch component… waits on the panel, it lists only what can replace an imported component: no layouts.
  const pick = useComponentPick();
  const listed = useMemo(() => (pick === undefined ? offered : offered.filter((component) => pickableFile(component) !== undefined)), [offered, pick]);
  const list = useMemo(() => rankInsertItems(listed, query), [listed, query]);
  const groups = useMemo(() => groupPaletteComponents(list), [list]);
  return (
    <div className="panel-section grow">
      <PaletteHeader source={props.createFrom} setCreating={setCreating} tooltip={tooltip} />
      <ComponentPickBanner pick={pick} />
      <PaletteSearch query={query} setQuery={setQuery} />
      <PaletteList
        pick={pick}
        groups={groups}
        query={query}
        componentCount={listed.length}
        roleRules={props.roleRules}
        management={props.management}
        canvas={props.canvas}
        allComponents={props.components}
        onInsert={props.onInsert}
        {...(props.onDragBegin === undefined ? {} : { onDragBegin: props.onDragBegin })}
        preview={preview}
        openUsage={usage.open}
        onRename={setRenaming}
      />
      <PalettePopups
        props={props}
        creating={creating}
        setCreating={setCreating}
        usage={usage}
        usageRef={usageRef}
        preview={preview.value}
        renaming={renaming}
        setRenaming={setRenaming}
      />
    </div>
  );
}

function useCreateRequest(request: number, source: ComponentCreationSource, setCreating: React.Dispatch<React.SetStateAction<boolean>>): void {
  const firstRequest = useRef(request);
  useEffect(() => {
    if (request === firstRequest.current) {
      return;
    }
    firstRequest.current = request;
    // The shortcut asks too: a role without component creation is not offered the dialog.
    if (source.kind === 'ready' && can(currentRole(), 'component:create')) {
      setCreating(true);
    }
  }, [request, setCreating, source.kind]);
}

function useComponentPreview() {
  const [value, setValue] = useState<(Point & { readonly component: ScanComponent }) | undefined>(undefined);
  // While a row's menu is open the hover card stays away: it is a fixed card at a higher layer than panel content, and a menu being
  // navigated, its submenu included, must never sit behind it.
  const blocked = useRef(false);
  const show = useCallback((component: ScanComponent, anchor: HTMLElement): void => {
    if (blocked.current) {
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const left = rect.right + 10;
    const top = Math.max(8, Math.min(rect.top, window.innerHeight - 260));
    setValue({ component, left, top });
  }, []);
  const cancel = useCallback((): void => {
    setValue(undefined);
  }, []);
  const block = useCallback((menuOpen: boolean): void => {
    blocked.current = menuOpen;
    if (menuOpen) {
      setValue(undefined);
    }
  }, []);
  return { value, show, cancel, block };
}

function useUsagePopup(onUsage: PalettePanelProps['onUsage'], cancelPreview: () => void) {
  const [value, setValue] = useState<UsagePopup | undefined>(undefined);
  const request = useRef(0);
  const close = useCallback((): void => {
    request.current += 1;
    setValue(undefined);
  }, []);
  const open = useCallback(
    async (component: ScanComponent, element: HTMLElement): Promise<void> => {
      cancelPreview();
      const token = request.current + 1;
      request.current = token;
      const anchor = usageAnchor(element);
      setValue({ kind: 'loading', name: component.name, anchor });
      let response: unknown;
      try {
        response = onUsage ? await onUsage(component) : { files: [] };
      } catch (error: unknown) {
        if (request.current === token) {
          setValue({ kind: 'error', name: component.name, anchor, message: cleanError(error) });
        }
        return;
      }
      const result = parseComponentUsage(response);
      if (request.current === token) {
        setValue(
          result.kind === 'error'
            ? { kind: 'error', name: component.name, anchor, message: result.message }
            : { kind: 'ready', name: component.name, anchor, files: result.files },
        );
      }
    },
    [cancelPreview, onUsage],
  );
  return { value, open, close };
}

function usageAnchor(element: HTMLElement): UsageAnchor {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, bottom: rect.bottom };
}

function PaletteHeader({
  source,
  setCreating,
  tooltip,
}: {
  readonly source: ComponentCreationSource;
  readonly setCreating: React.Dispatch<React.SetStateAction<boolean>>;
  readonly tooltip: ReturnType<typeof useDelayedTooltip>;
}) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const canCreate = source.kind === 'ready';
  const allowed = can(useCurrentRole(), 'component:create');
  return (
    <>
      <PanelHeader
        title={translate('palette.panel.title')}
        actions={
          <span hidden={!allowed} className="tip-anchor" onMouseEnter={tooltip.show} onMouseLeave={tooltip.hide}>
            <button
              className="ghost"
              aria-label={translate('palette.panel.new')}
              disabled={!canCreate}
              onClick={() => {
                tooltip.hide();
                setCreating(true);
              }}
            >
              <PlusIcon size={14} />
            </button>
          </span>
        }
      />
      {tooltip.value && (
        <div className="rail-tooltip below" style={tooltip.value}>
          {canCreate
            ? translate('palette.panel.newShortcut', { shortcut: shortcutLabel('A', 'primary-shift', currentDesktopPlatform()) })
            : translateDescribed({ message: source.reason, messageRef: source.reasonRef })}
        </div>
      )}
    </>
  );
}

function PaletteSearch({ query, setQuery }: { readonly query: string; readonly setQuery: React.Dispatch<React.SetStateAction<string>> }) {
  const translate = useTranslate();
  return <PanelSearch value={query} placeholder={translate('palette.panel.search')} onChange={setQuery} />;
}

interface PaletteListProps {
  readonly groups: readonly (readonly [string, readonly ScanComponent[]])[];
  readonly query: string;
  readonly componentCount: number;
  readonly roleRules: PaletteRoleRules | undefined;
  readonly management: PaletteManagement | undefined;
  readonly canvas: PaletteCanvas | undefined;
  /** Every component of the project, hidden ones too, for a folder's counts in the Roles submenu. */
  readonly allComponents: readonly ScanComponent[];
  readonly onInsert: (name: string) => void;
  readonly onDragBegin?: () => void;
  readonly preview: ReturnType<typeof useComponentPreview>;
  readonly openUsage: (component: ScanComponent, anchor: HTMLElement) => Promise<void>;
  /** Opens the rename and move dialog on a component, focused on the name or on the folder. */
  readonly onRename: (request: RenameRequest) => void;
  /** An open Switch component… (src/ui/componentPick.ts): a click on a row answers it. */
  readonly pick: ComponentRequest | undefined;
}

/** How long after a click that picked a double-click still belongs to it, not to an insert. */
const PICK_DOUBLE_CLICK_MS = 1000;

interface RenameRequest {
  readonly component: ScanComponent;
  readonly focus: 'name' | 'folder';
}

/** Components drawn first, and appended each time the list's end comes near (src/ui/growingSlice.ts); search covers every one. */
const PALETTE_BATCH = 200;

/** The groups cut after the first `count` components: whole groups while they fit, then the front of the group that straddles. */
export function groupsUpTo(groups: PaletteListProps['groups'], count: number): PaletteListProps['groups'] {
  const drawn: (readonly [string, readonly ScanComponent[]])[] = [];
  let left = count;
  for (const [folder, items] of groups) {
    if (left > 0) {
      drawn.push([folder, items.length <= left ? items : items.slice(0, left)]);
      left -= items.length;
    }
  }
  return drawn;
}

function PaletteList(props: PaletteListProps) {
  const itemCount = useMemo(() => props.groups.reduce((count, [, items]) => count + items.length, 0), [props.groups]);
  // One role subscription for the whole list, however many rows it draws: a row that subscribed would add a listener each.
  const role = useCurrentRole();
  const slice = useScrolledSlice(`${props.query}|${props.pick === undefined ? 'browse' : 'pick'}`, itemCount, PALETTE_BATCH);
  const drawn = useMemo(() => groupsUpTo(props.groups, slice.shown), [props.groups, slice.shown]);
  // A folder's files and the files under its path are read once per list, not once per header.
  const byFolder = useMemo(() => folderFiles(props.allComponents), [props.allComponents]);
  return (
    <div className="panel-body" onMouseLeave={props.preview.cancel}>
      {drawn.map(([folder, items]) => (
        <React.Fragment key={folder || '__root'}>
          {folder && (
            <div className="palette-folder">
              {folder}
              <FolderRoles folder={folder} props={props} role={role} byFolder={byFolder} />
            </div>
          )}
          {items.map((component) => (
            <PaletteItem key={component.path} component={component} props={props} role={role} />
          ))}
        </React.Fragment>
      ))}
      {slice.more && <div className="palette-sentinel" ref={slice.sentinelRef} aria-hidden="true" />}
      {itemCount === 0 && <PaletteEmpty count={props.componentCount} query={props.query} />}
    </div>
  );
}

/** Each component folder's rule files, and every component's rule file by path, for the folder headers' menus. */
interface FolderFiles {
  readonly files: ReadonlyMap<string, readonly string[]>;
  readonly all: readonly { readonly file: string; readonly component: ScanComponent }[];
}

function folderFiles(components: readonly ScanComponent[]): FolderFiles {
  const files = new Map<string, string[]>();
  const all: { readonly file: string; readonly component: ScanComponent }[] = [];
  for (const component of components) {
    const file = componentRuleFile(component);
    if (file !== undefined) {
      all.push({ file, component });
      files.set(component.folder, [...(files.get(component.folder) ?? []), file]);
    }
  }
  return { files, all };
}

function PaletteItem({ component, props, role }: { readonly component: ScanComponent; readonly props: PaletteListProps; readonly role: RoleView }) {
  const translate = useTranslate();
  // Dimmed, with its reason on the icon: this admin's rules keep the component out of search.
  const unsearched = searchHidden(role, component);
  const tooltip = useDelayedTooltip();
  const why = unsearched ? translate('palette.panel.searchHidden') : undefined;
  const picking = props.pick === undefined ? undefined : pickableFile(component);
  const answeredAtMs = useRef(Number.NEGATIVE_INFINITY);
  const classes = ['palette-item', unsearched ? 'is-search-hidden' : '', picking !== undefined && picking === props.pick?.current ? 'is-current' : '']
    .filter((name) => name !== '')
    .join(' ');
  return (
    <div
      className={classes}
      draggable={picking === undefined}
      data-tooltip={translate(picking === undefined ? 'palette.panel.itemHint' : 'palette.pick.itemHint')}
      data-pick-file={picking}
      onClick={(event) => {
        if (picking !== undefined) {
          answeredAtMs.current = event.timeStamp;
          answerComponentRequest(picking);
        }
      }}
      onMouseEnter={(event) => props.preview.show(component, event.currentTarget)}
      onDragStart={(event) => startComponentDrag(event, component, props)}
      onDragEnd={clearDrag}
      onDoubleClick={(event) => {
        // A double-click that picked has ended the pick by its second click; it must not also add the component to the page.
        if (props.pick === undefined && event.timeStamp - answeredAtMs.current > PICK_DOUBLE_CLICK_MS) {
          props.onInsert(component.path);
        }
      }}
    >
      <span
        className="icon"
        // An empty title keeps the row's own hint from covering the tip that says why the row is dimmed.
        {...(why === undefined ? {} : { title: '', role: 'img', 'aria-label': why, onMouseEnter: tooltip.show, onMouseLeave: tooltip.hide })}
      >
        {component.isLayout ? <LayoutIcon size={14} /> : <ElementComponentIcon size={14} />}
      </span>
      {why !== undefined && tooltip.value !== undefined && <FittedTooltip anchor={tooltip.value}>{why}</FittedTooltip>}
      <ItemRoles component={component} props={props} role={role} />
      <span className="label">
        {prettyComponentName(component.name)}
        <div className="sub">
          <button
            type="button"
            className="palette-instances"
            disabled={component.instances === undefined || component.instances === 0}
            onClick={(event) => {
              event.stopPropagation();
              void props.openUsage(component, event.currentTarget);
            }}
            onMouseDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onDragStart={(event) => event.preventDefault()}
          >
            {component.instances === undefined ? (
              <span className="panel-loading-label">{translate('palette.panel.checking')}</span>
            ) : (
              translate('palette.panel.instances', { count: component.instances })
            )}
          </button>
        </div>
      </span>
    </div>
  );
}

// The "…" for one component: Edit settings, Open canvas, Show instances, Roles (when the project has roles), then Duplicate and Delete. Rows the
// viewer's role may not use, or the host cannot do, are left out; Delete is shown disabled, with why, while the component is used.
function ItemRoles({ component, props, role }: { readonly component: ScanComponent; readonly props: PaletteListProps; readonly role: RoleView }) {
  const translate = useTranslate();
  const file = componentRuleFile(component);
  const rules = props.roleRules;
  const management = props.management;
  const entries = (anchor: HTMLElement | undefined): readonly MenuEntry[] => {
    const settings: readonly MenuEntry[] =
      management !== undefined && file !== undefined && can(role, 'panel:properties')
        ? [
            {
              kind: 'item',
              id: 'settings',
              label: translate('palette.menu.editSettings'),
              icon: <GearIcon size={14} />,
              onSelect: () => management.editSettings(component),
            },
          ]
        : [];
    const canvas = props.canvas;
    const canvasEntry: readonly MenuEntry[] =
      canvas !== undefined && canvas.canOpen(component) && can(role, 'component:edit')
        ? [
            {
              kind: 'item',
              id: 'canvas',
              label: translate('componentCanvas.menu.open'),
              icon: <CanvasIcon size={14} />,
              onSelect: () => canvas.open(component),
            },
          ]
        : [];
    const instances: MenuEntry = {
      kind: 'item',
      id: 'instances',
      label: translate('palette.roles.showInstances'),
      icon: <TargetIcon size={14} />,
      disabled: anchor === undefined || component.instances === undefined || component.instances === 0,
      onSelect: () => {
        if (anchor !== undefined) {
          void props.openUsage(component, anchor);
        }
      },
    };
    const roles: readonly MenuEntry[] =
      rules === undefined || file === undefined
        ? []
        : [{ ...rolesSubmenu(rules, { kind: 'component', path: file }, [file], translate), icon: <UsersIcon size={14} /> }];
    return [...settings, ...canvasEntry, instances, ...roles, ...componentChanges(component, file, props, role, translate)];
  };
  return <PaletteRowMenu entries={entries} name={prettyComponentName(component.name)} onOpenChange={props.preview.block} />;
}

function componentChanges(
  component: ScanComponent,
  file: string | undefined,
  props: PaletteListProps,
  role: RoleView,
  translate: ReturnType<typeof useTranslate>,
): readonly MenuEntry[] {
  const management = props.management;
  if (management === undefined || file === undefined) {
    return [];
  }
  const item: ManagedItem = { kind: 'component', path: file, name: component.name, files: 1 };
  const renamable: readonly MenuEntry[] =
    management.rename !== undefined && can(role, 'component:edit')
      ? [
          {
            kind: 'item',
            id: 'rename',
            label: translate('palette.menu.rename'),
            icon: <PencilIcon size={14} />,
            onSelect: () => props.onRename({ component, focus: 'name' }),
          },
          {
            kind: 'item',
            id: 'move',
            label: translate('palette.menu.move'),
            icon: <MoveFolderIcon size={14} />,
            onSelect: () => props.onRename({ component, focus: 'folder' }),
          },
        ]
      : [];
  const duplicate: readonly MenuEntry[] = can(role, 'component:create')
    ? [{ kind: 'item', id: 'duplicate', label: translate('palette.menu.duplicate'), icon: <CopyIcon size={14} />, onSelect: () => management.duplicate(item) }]
    : [];
  const remove: readonly MenuEntry[] = can(role, 'component:edit') ? [deleteRow(translate, () => management.remove(item))] : [];
  return renamable.length + duplicate.length + remove.length === 0 ? [] : [{ kind: 'divider', id: 'changes' }, ...renamable, ...duplicate, ...remove];
}

// Delete: always offered. What it would take out (instances, imports, settings) is worked out and confirmed when chosen,
// and a use it cannot rewrite is listed there (src/app/shell/componentRemovalDialog.tsx), so the row needs no count.
function deleteRow(translate: ReturnType<typeof useTranslate>, onSelect: () => void): MenuEntry {
  return { kind: 'item', id: 'delete', label: translate('palette.menu.delete'), icon: <TrashIcon size={14} />, danger: true, onSelect };
}

// The same for a folder header: Roles over the folder, then Duplicate and Delete of the folder and every component under it.
function FolderRoles({
  folder,
  props,
  role,
  byFolder,
}: {
  readonly folder: string;
  readonly props: PaletteListProps;
  readonly role: RoleView;
  readonly byFolder: FolderFiles;
}) {
  const translate = useTranslate();
  const files = byFolder.files.get(folder) ?? [];
  const first = files[0];
  const rules = props.roleRules;
  const path = first === undefined ? '' : first.slice(0, first.lastIndexOf('/'));
  if (path === '') {
    return undefined;
  }
  // Only built when the menu opens: the scan of every component is not paid per header per render.
  const entries = (): readonly MenuEntry[] => [
    ...(rules === undefined ? [] : [{ ...rolesSubmenu(rules, { kind: 'folder', path }, files, translate), icon: <UsersIcon size={14} /> }]),
    ...folderChanges(
      { folder, path, under: byFolder.all.filter((entry) => entry.file.startsWith(`${path}/`)).map((entry) => entry.component) },
      props,
      role,
      translate,
    ),
  ];
  return <PaletteRowMenu entries={entries} name={folder} onOpenChange={props.preview.block} />;
}

function folderChanges(
  folder: { readonly folder: string; readonly path: string; readonly under: readonly ScanComponent[] },
  props: PaletteListProps,
  role: RoleView,
  translate: ReturnType<typeof useTranslate>,
): readonly MenuEntry[] {
  const management = props.management;
  if (management === undefined) {
    return [];
  }
  const item: ManagedItem = { kind: 'folder', path: folder.path, name: folder.folder, files: folder.under.length };
  const duplicate: readonly MenuEntry[] = can(role, 'component:create')
    ? [{ kind: 'item', id: 'duplicate', label: translate('palette.menu.duplicate'), icon: <CopyIcon size={14} />, onSelect: () => management.duplicate(item) }]
    : [];
  const remove: readonly MenuEntry[] = can(role, 'component:edit') ? [deleteRow(translate, () => management.remove(item))] : [];
  return duplicate.length + remove.length === 0 ? [] : [{ kind: 'divider', id: 'changes' }, ...duplicate, ...remove];
}

function startComponentDrag(event: React.DragEvent<HTMLDivElement>, component: ScanComponent, props: PaletteListProps): void {
  props.preview.cancel();
  event.dataTransfer.setData('avb/component', component.name);
  event.dataTransfer.setData('avb/component-path', component.path);
  allowDragEffect(event.dataTransfer, 'copy');
  setDrag({ kind: 'component', name: component.name, path: component.path });
  if (props.onDragBegin) {
    setTimeout(props.onDragBegin, 0);
  }
}

function PaletteEmpty({ count, query }: { readonly count: number; readonly query: string }) {
  const translateRich = useTranslateRich();
  const translate = useTranslate();
  return (
    <div className="props-empty">
      {count === 0 ? translateRich('palette.panel.none', { folder: <code>src/components</code> }) : translate('palette.panel.noMatch', { query: query.trim() })}
    </div>
  );
}

function PalettePopups({
  props,
  creating,
  setCreating,
  usage,
  usageRef,
  preview,
  renaming,
  setRenaming,
}: {
  readonly props: PalettePanelProps;
  readonly creating: boolean;
  readonly setCreating: React.Dispatch<React.SetStateAction<boolean>>;
  readonly usage: ReturnType<typeof useUsagePopup>;
  readonly usageRef: React.RefObject<HTMLDivElement>;
  readonly preview: ReturnType<typeof useComponentPreview>['value'];
  readonly renaming: RenameRequest | undefined;
  readonly setRenaming: (request: RenameRequest | undefined) => void;
}) {
  const source = props.createFrom;
  const candidates = useMemo(() => componentCandidates(props.components), [props.components]);
  return (
    <>
      {creating && source.kind === 'ready' && (
        <CreateComponentModal
          source={source}
          components={candidates}
          root={props.management?.rename?.roots[0] ?? DEFAULT_PROJECT_FOLDERS.components[0] ?? 'src/components'}
          onClose={() => setCreating(false)}
          onCreate={(name, options) => {
            setCreating(false);
            props.onCreateComponent(name, options);
          }}
        />
      )}
      {usage.value && (
        <InstancesPopup
          popupRef={usageRef}
          usage={usage.value}
          here={props.pageInstances?.(usage.value.name) ?? []}
          onClose={usage.close}
          onOpen={(file) => {
            usage.close();
            props.onOpenUsage?.(file);
          }}
          onSelect={(id) => {
            usage.close();
            props.onSelectInstance?.(id);
          }}
        />
      )}
      {renaming !== undefined && props.management?.rename !== undefined && (
        <RenameDialogHost request={renaming} components={props.components} rename={props.management.rename} onClose={() => setRenaming(undefined)} />
      )}
      {preview && props.devUrl && (
        <ComponentPreviewPopup
          preview={preview}
          devURL={props.devUrl}
          trailingSlash={props.trailingSlash}
          {...(props.resolvePreviewURL ? { resolvePreviewURL: props.resolvePreviewURL } : {})}
        />
      )}
    </>
  );
}

// Each component's project-relative file and name, for the Create and Rename dialogs; a package component has no file and is left out.
function componentCandidates(components: readonly ScanComponent[]): readonly RenameCandidate[] {
  return components.flatMap((other) => {
    const otherFile = componentRuleFile(other);
    return otherFile === undefined ? [] : [{ file: otherFile, name: other.name }];
  });
}

// The dialog over the panel's components: names and files come from the scan, so a taken name is known without asking main.
function RenameDialogHost(props: {
  readonly request: RenameRequest;
  readonly components: readonly ScanComponent[];
  readonly rename: RenameHost;
  readonly onClose: () => void;
}) {
  const { component } = props.request;
  const file = componentRuleFile(component);
  const candidates = useMemo(() => componentCandidates(props.components), [props.components]);
  if (file === undefined) {
    return undefined;
  }
  return (
    <RenameComponentDialog
      file={file}
      name={component.name}
      components={candidates}
      roots={props.rename.roots}
      focus={props.request.focus}
      plan={props.rename.plan}
      onClose={props.onClose}
      onApply={(request, change) => {
        props.onClose();
        void props.rename.apply(component, request, change);
      }}
    />
  );
}
