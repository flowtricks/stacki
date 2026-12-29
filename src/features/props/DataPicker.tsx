import type { RefCallback } from 'react';
import { useGrowingSlice } from '../../ui/growingSlice';
import { useCodeAccess } from '../../ui/CodeAccess';
import { CodeInline } from '../../ui/CodeBlock';
import React, { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { ContentCollectionIcon } from '../../ui/ElementIcons';
import { ChevronRightIcon, ChevronLeftIcon, CmsIcon, ElementComponentIcon, FileIcon, CodeIcon, GearIcon, FrontmatterVariableIcon } from '../../ui/Icons';
import { writtenPathOf } from '../../editor/entryFields';
import { pathSteps, previewText, treeKindLabel } from '../../editor/dataSample';
import type { TypedMessageRef, Translator } from '../../../shared/properties/i18n/messageRef';
import { useTranslate, useTranslateRef } from '../../lib/i18n/useTranslate';
import {
  entryPageOf,
  entryPath,
  dataFileOfSection,
  isComponentSection,
  PROJECT_DATA_SECTION,
  sectionHeads,
  missingLabel,
  pagesOfPath,
  settingsKeyOf,
  shownEntryRows,
  steppedEntryIndex,
  type DataOrigin,
  type EntryPages,
} from './dataPickerModel';
import {
  DataSearch,
  DataSection,
  DataSubsection,
  DataTreeRow,
  ItemNavigation,
  PreviewValue,
  dataRowIndentPx,
  type DataRowTone,
  type ItemPosition,
} from '../../ui/DataTree';
import type { PropSettingsOffer } from './newPropModel';
import type { MessageKey } from '../../../shared/properties/i18n/messageRef';
import { CHIP_KIND_ICONS } from '../../ui/chipKind/chipIcons';
import { isDecisive, type ChipKind } from '../../ui/chipKind/chipKind';
import { chipKindWords } from '../../ui/chipKind/chipKindWords';
import { chipValueOfNode } from '../../ui/chipKind/chipScope';
import { useAssetEntries } from '../../ui/AssetField';
import { ImportedImageContext, ImportedThumb, type ImportedImageSite } from '../../ui/importedImage';
import { revealPathOf } from './dataPickerReveal';
import { imageAddressSpec } from './dataPickerImages';
import type { FrontmatterPart } from '../../editor/dataParts';
import { PROJECT_FILES_GROUP, foldKeysOf, orderFrontmatterParts, partContext, partHeading, rootCountOf, slotOf, startOpenKeys } from './dataPickerParts';
import type { ImportNeed } from '../../editor/dataSample';
import type { PickNeed } from '../../editor/bindings';
import { DataEditRow, type DataEditRowProps } from './dataHome/DataEditRow';
import type { BindingAccepts } from '../../../shared/properties/bindingAccepts';
import { acceptsReasonKey, nothingTakesKey, rowFitsOf, shownRoots, type RowFit } from './dataPickerAccepts';
import { Switch } from '../../ui/Switch';

// The data behind the page, as something you can look through rather than
// something you have to already know. Every row is a value that is in scope
// here, with what it currently holds beside it — so choosing what a prop is
// bound to is reading a list of real content, not writing `post.data.pubDate`
// from memory.
//
// The tree comes from dataTree(); this only decides what is open, what a
// search matches, and what a click means.

// Every ancestor of a path, so opening the picker on an existing binding shows
// it rather than making you find it: `post.data.title` opens post and post.data.
function ancestorsOf(path: string | undefined): string[] {
  const pathText = path || '';
  assert(pathText.length <= LIMITS.attrCharsMax, 'DataPicker: binding path limit exceeded');
  // Every step's prefix but the whole path: `posts[0]` is one step down from
  // `posts`, and `post.data["campus-name"]` one down from `post.data`.
  const steps = pathSteps(pathText) ?? [];
  return steps.slice(0, -1).map((step) => pathText.slice(0, step.end));
}

function flatten(nodes: readonly PickerNode[]): PickerNode[] {
  const pending = nodes.map((node) => ({ node, depth: 0 })).reverse();
  const out: PickerNode[] = [];
  assert(pending.length <= LIMITS.treeNodesMax, 'DataPicker: node limit exceeded');
  for (let visited = 0; pending.length; visited++) {
    assert(visited < LIMITS.treeNodesMax, 'DataPicker: node limit exceeded');
    const next = pending.pop();
    assert(next !== undefined, 'DataPicker: queued node exists');
    assert(next.depth <= LIMITS.treeDepthMax, 'DataPicker: depth limit exceeded');
    out.push(next.node);
    const children = next.node.children ?? [];
    assert(out.length + pending.length + children.length <= LIMITS.treeNodesMax, 'DataPicker: node limit exceeded');
    for (let index = children.length - 1; index >= 0; index--) {
      const node = children[index];
      assert(node !== undefined, 'DataPicker: child exists');
      pending.push({ node, depth: next.depth + 1 });
    }
  }
  return out;
}

/**
 * The rows a search shows, flat, in tree order: every node whose path or value
 * holds `needle` (lower case). Each keeps its root, so a field found inside a
 * collection or a data file still writes that source's query or import when
 * it is picked.
 */
export function searchMatches(tree: readonly PickerNode[], needle: string): { readonly node: PickerNode; readonly root: PickerNode }[] {
  assert(needle === needle.toLowerCase(), 'searchMatches: the needle is lower case');
  return withRoots(tree).filter(({ node }) => node.path.toLowerCase().includes(needle) || String(node.preview).toLowerCase().includes(needle));
}

// Every node with the root it hangs from, roots included, in the order the
// tree lists them: search shows them flat and still needs each one's source.
function withRoots(tree: readonly PickerNode[]): { readonly node: PickerNode; readonly root: PickerNode }[] {
  const out = tree.flatMap((root) => flatten([root]).map((node) => ({ node, root })));
  assert(out.length <= LIMITS.treeNodesMax * Math.max(tree.length, 1), 'DataPicker: node limit exceeded');
  return out;
}

/**
 * What picking under `root` has to write first, or undefined for data already
 * in scope. resolvePick checks the picked path against the need's name; the
 * Source picker addresses its roots its own way and reads only the path.
 */
export function needOf(root: Pick<PickerNode, 'query' | 'importNeed'>): PickNeed | undefined {
  if (root.query !== undefined) {
    return { kind: 'collection', collection: root.query.collection, name: root.query.name };
  }
  if (root.importNeed !== undefined) {
    return { kind: 'import', import: root.importNeed, name: root.importNeed.name };
  }
  return undefined;
}

// A field can be bound to something the tree doesn't hold — an optional
// field an entry left unset, or data the app can't see the shape of. The path is still
// what the chip says, so it is shown where it belongs and marked, rather than
// leaving the picker looking like it doesn't know what the chip points at.
function withCurrent(tree: readonly PickerNode[], current: string | undefined, translate: Translator) {
  const flat = flatten(tree);
  if (!current) {
    return tree;
  }
  if (flat.some((node) => node.path === current)) {
    return tree;
  }
  const anchors: PickerNode[] = [];
  for (const ancestor of ancestorsOf(current)) {
    const found = flat.find((node) => node.path === ancestor);
    if (found) {
      anchors.push(found);
    }
  }
  const anchor = anchors[anchors.length - 1];
  const missing: PickerNode = {
    path: current,
    key: anchor ? current.slice(anchor.path.length).replace(/^\./, '') : current,
    // "not in this entry" only for a field a collection entry left unset;
    // anything else says what is really known about it (dataPickerModel.ts).
    kind: missingLabel(anchors, translate),
    preview: '',
    children: undefined,
    missing: true,
  };
  if (!anchor) {
    return [...(tree || []), missing];
  }
  // The bounded flatten above already proved the tree stays inside the depth limit;
  // the graft checks it again on its own walk.
  const anchorPath = anchor.path;
  const graft = (nodes: readonly PickerNode[], depth: number): readonly PickerNode[] => {
    assert(depth <= LIMITS.treeDepthMax, 'DataPicker: depth limit exceeded');
    return nodes.map((node) =>
      node.path === anchorPath
        ? { ...node, children: [...(node.children || []), missing] }
        : node.children
          ? { ...node, children: graft(node.children, depth + 1) }
          : node,
    );
  };
  return graft(tree || [], 0);
}

type Navigation = ItemPosition;
interface Entries extends Navigation {
  readonly label: string;
  readonly onStep: (step: -1 | 1) => void;
}
export interface PickerNode {
  readonly path: string;
  readonly key: string;
  readonly kind: string;
  readonly preview: string;
  /** The preview as a message reference when it is worded ("3 items"); `preview` is its English. */
  readonly previewRef?: TypedMessageRef | undefined;
  readonly children: readonly PickerNode[] | undefined;
  readonly section?: string;
  readonly nav?: Navigation;
  readonly entryCount?: number;
  readonly query?: { readonly collection: string; readonly name: string };
  readonly importNeed?: ImportNeed;
  /** Why the row cannot be bound (an imported function): it is drawn dimmed, says why, and picks nothing. */
  readonly unbindable?: string;
  /** The reason as a message reference, so the picker can say it in the active language; `unbindable` is its English. */
  readonly unbindableRef?: TypedMessageRef | undefined;
  /** A muted word in place of a value: a prop the instance does not pass and has no default reads "not set". */
  readonly note?: string;
  /** The code a value is written as when only running it would tell (`formatPrice(price)`): the tooltip shows it. */
  readonly code?: string | undefined;
  readonly noteRef?: TypedMessageRef | undefined;
  /** A muted line under the name: where the row lives, when two rows could be mistaken for each other. */
  readonly detail?: string;
  /** The detail as a message reference, said in the active language; it is drawn in place of `detail`. */
  readonly detailRef?: TypedMessageRef | undefined;
  readonly lazy?: boolean;
  /** A collection with no entries and no schema: it opens to say so. */
  readonly noEntries?: boolean;
  /** An entry may leave the value out: a binding beneath it is written with `?.`. */
  readonly mayBeMissing?: boolean;
  readonly pickable?: boolean;
  readonly missing?: boolean;
  readonly image?: string;
  /** The module an imported image is read from; the row's icon becomes the picture. */
  readonly importSpec?: string;
  /** The dev server's address of a sampled image (`/@fs/…/hero.webp`): its picture is drawn from the project file it names. */
  readonly imageAddress?: string | undefined;
  /** The part of its group the root is listed under (dataParts.ts): the frontmatter's Imports or Imported files. */
  readonly part?: FrontmatterPart;
}
export interface DataPickerProps {
  readonly tree?: readonly PickerNode[] | undefined;
  readonly current?: string | undefined;
  readonly entries?: Entries | undefined;
  readonly onStepItem?: (path: string, step: -1 | 1, count: number, index: number) => void;
  /** `need` is what the file has to read first: a collection's query, or a data file's import. */
  readonly onPick: (path: string, need: PickNeed | undefined) => void;
  /**
   * A row needs data the app has not read: a collection opened for the first
   * time (`index` undefined), or the entry its pager stepped to.
   */
  readonly onExpand?: (node: PickerNode, index: number | undefined) => void;
  /** Which file is being bound, so each group of rows can say where its data lives. */
  readonly origin?: DataOrigin | undefined;
  readonly onWrite?: () => void;
  /** The footer's Edit row for the chip the picker was opened on (dataHome/DataEditRow.tsx); absent, no row. */
  readonly edit?: DataEditRowProps | undefined;
  readonly footer?: boolean;
  /** Rows above the search, for what the field can do besides pick: "New Text property" in a component. */
  readonly lead?: ReactNode;
  /** Opens a prop's settings from its row. A host without it shows no gear. */
  readonly propSettings?: PropSettingsOffer | undefined;
  /**
   * Whether a group of data the file does not read yet (a project data file,
   * the content collections) starts folded under its heading: `folded`, the
   * default, in a binding picker where it sits below what is in scope; `open`
   * where those groups are all there is to choose from (the loop's Source).
   */
  readonly sources?: 'folded' | 'open';
  /**
   * `lead`: only the rows above the search, for a field with nothing to pick
   * but what it can do (a prop's Visibility in its settings: Create
   * conditional). `data`, the default: the search and the tree under them.
   */
  readonly rows?: 'data' | 'lead';
  /**
   * The one kind of value the field takes (a loop's Source takes a list, a text
   * prop text). Every row of another kind is dimmed, says why and picks nothing;
   * a row holding one that fits stays open to reach it (dataPickerAccepts.ts).
   * Absent, the field takes anything and nothing is dimmed.
   */
  readonly accepts?: BindingAccepts | undefined;
}

export default function DataPicker(props: DataPickerProps) {
  const allowCode = useCodeAccess();
  const { entries, onStepItem, onPick, onWrite, edit, footer = true, lead } = props;
  const translate = useTranslate();
  const state = useDataPicker(props);
  const { query, setQuery, searchRef, listRef } = state;
  const origin = props.origin;
  const { propSettings } = props;
  const editing = propSettings === undefined ? undefined : state.settingsKey;
  return (
    <>
      {/* Hidden rather than unmounted while a prop's settings are open, so what
          was opened, stepped to and searched for is still there afterwards. */}
      <div className={editing === undefined ? 'data-picker' : 'data-picker is-covered'}>
        {/* Inset like the list's rows (.dp-list), so the rows above the search line up with the ones below it. */}
        {lead !== undefined && <div className="dp-lead">{lead}</div>}
        {/* Which entry the values below are FROM. A dynamic route stands for
          many, and the one on the canvas is the one being read here — so
          stepping through them previews the page against other content and
          re-reads this list against it at the same time. */}
        {entries && entries.count > 1 && <EntryNavigation entries={entries} />}
        {props.rows !== 'lead' && (
          <>
            <DataSearch
              value={query}
              label={translate('props.dataPicker.search')}
              inputRef={searchRef}
              activeId={query === '' && state.current !== undefined ? state.selectedId : undefined}
              onEnter={() => {
                if (query === '') {
                  state.pickCurrent();
                }
              }}
              onChange={setQuery}
              end={
                props.accepts === undefined ? undefined : (
                  <OnlyMatchingSwitch on={state.onlyMatching} onToggle={() => state.setOnlyMatching(state.onlyMatching ? 'off' : 'on')} />
                )
              }
            />
            <DataPickerResults state={state} origin={origin} folding={props.sources ?? 'folded'} onPick={onPick} onStepItem={onStepItem} listRef={listRef} />
          </>
        )}
        {/* Above "Write an expression…", because it is about the thing already
          bound rather than about replacing it. Only ever rendered for a picker
          opened on a specific chip — the field's own handle opens this on
          nothing in particular, and there is no "the" value to edit then. */}
        {allowCode && edit !== undefined && <DataEditRow {...edit} />}
        {allowCode && footer && (
          <div className="dp-foot" onMouseDown={(event) => event.preventDefault()} onClick={onWrite}>
            <CodeIcon size={11} />
            {translate('props.dataPicker.writeExpression')}
          </div>
        )}
      </div>
      {editing !== undefined && propSettings !== undefined && <div className="dp-property-settings">{propSettings.render(editing, state.closeSettings)}</div>}
    </>
  );
}

// Search results drawn at first, and added each time the list nears its end.
const MATCHES_BATCH = 200;

function DataPickerResults({
  state,
  origin,
  folding,
  onPick,
  onStepItem,
  listRef,
}: {
  readonly state: PickerState;
  readonly origin: DataOrigin | undefined;
  readonly folding: 'folded' | 'open';
  readonly onPick: DataPickerProps['onPick'];
  readonly onStepItem: DataPickerProps['onStepItem'];
  readonly listRef: React.RefObject<HTMLDivElement>;
}) {
  const translate = useTranslate();
  const { matches: allMatches, tree: allRoots } = state;
  const pictures = useImportPictures(allRoots);
  // Only matching: the rows the field cannot take are left out, and a group with none left loses its heading too.
  const tree = state.hideBlocked ? shownRoots(allRoots, state.fits) : allRoots;
  const matches = allMatches === undefined || !state.hideBlocked ? allMatches : allMatches.filter((match) => state.fitOf(match.node) !== 'blocked');
  const nothingFits = state.hideBlocked && state.acceptsKind !== undefined && allRoots.length > 0 && tree.length === 0;
  // A search can match thousands of paths: a batch is drawn, and more as the list is scrolled.
  const slice = useGrowingSlice(state.query, matches?.length ?? 0, MATCHES_BATCH);
  const { rootRef, sentinelRef } = slice;
  const attachSentinel = useCallback<RefCallback<HTMLDivElement>>(
    (element) => {
      if (element?.parentElement) {
        rootRef(element.parentElement);
      }
      sentinelRef(element);
    },
    [rootRef, sentinelRef],
  );
  return (
    <ImportedImageContext.Provider value={pictures.site}>
      <ImportPicturePaths.Provider value={pictures.paths}>
        <div className="dp-list" ref={listRef}>
          {/* Search uses full paths because the flattened rows lose their parents. */}
          {matches ? (
            matches.slice(0, slice.shown).map((match, index) => {
              // A result keeps the part it lives in: "Frontmatter › Imports" is said where that part's results start.
              const context = partContext(match.root, origin, translate);
              const previous = matches[index - 1];
              const heading = context !== undefined && (previous === undefined || partContext(previous.root, origin, translate) !== context);
              return (
                <React.Fragment key={match.node.path}>
                  {heading && <DataSubsection heading={context} />}
                  <DataRow node={match.node} depth={0} showPath root={match.root} state={state} onPick={onPick} onStepItem={onStepItem} />
                </React.Fragment>
              );
            })
          ) : (
            <DataRoots nodes={tree} origin={origin} folding={folding} state={state} onPick={onPick} onStepItem={onStepItem} />
          )}
          {matches !== undefined && slice.more && <div ref={attachSentinel} aria-hidden="true" />}
          {nothingFits && state.acceptsKind !== undefined ? (
            <div className="dp-empty dp-empty-fit">
              {translate(nothingTakesKey(state.acceptsKind))}
              <button type="button" className="dp-empty-action" onMouseDown={(event) => event.preventDefault()} onClick={() => state.setOnlyMatching('off')}>
                {translate('props.dataPicker.showAll')}
              </button>
            </div>
          ) : (
            ((matches && !matches.length) || (!matches && !tree.length)) && (
              <div className="dp-empty">{matches ? translate('props.dataPicker.noMatch') : translate('props.dataPicker.empty')}</div>
            )
          )}
        </div>
      </ImportPicturePaths.Provider>
    </ImportedImageContext.Provider>
  );
}

// The rows that draw a picture: every image import, and every sampled image in the tree. Their files are read a
// couple at a time (assetThumbnails.ts).
const ImportPicturePaths = createContext<ReadonlySet<string>>(new Set());

// The project's files are read only when the tree has an image import to draw, and only here, once for every row.
function useImportPictures(tree: readonly PickerNode[]): { readonly site: ImportedImageSite; readonly paths: ReadonlySet<string> } {
  const outer = useContext(ImportedImageContext);
  const paths = useMemo(() => {
    const found = new Set<string>();
    for (const node of tree) {
      if (node.importSpec !== undefined) {
        found.add(node.path);
      }
    }
    // A sampled image (Astro's `{ src, … }`) anywhere in the tree draws its picture too.
    for (const node of flatten(tree)) {
      if (node.imageAddress !== undefined) {
        found.add(node.path);
      }
    }
    return found;
  }, [tree]);
  const entries = useAssetEntries(paths.size > 0 ? outer.projectPath : undefined);
  const site = useMemo(() => ({ ...outer, entries: entries.length === 0 ? undefined : entries }), [outer, entries]);
  return { site, paths };
}

function useDataPicker({ tree: rawTree, current: written, onExpand, onPick, propSettings, accepts }: DataPickerProps) {
  const translate = useTranslate();
  // The row the chip reads, as the tree keys it (`services?.[0]` is `services[0]`,
  // `Astro.props.x` is the prop `x`), or none for a chip that computes its value.
  const current = useMemo(() => revealPathOf(written, rawTree ?? []), [written, rawTree]);
  // Which folded source groups are open, by section, for as long as the picker is.
  // A group holding the current binding starts open, so the picker opens ON it.
  const [sections, setSections] = useState<ReadonlySet<string>>(() => sectionsHolding(rawTree ?? [], current));
  const [query, setQuery] = useState('');
  const [settingsKey, setSettingsKey] = useState<string | undefined>(undefined);
  const tree = useMemo(() => orderFrontmatterParts(withCurrent(rawTree ?? [], current, translate)), [rawTree, current, translate]);
  // How each row fits the kind the field takes: once per tree, read by every row and by Enter in the search.
  const fits = useMemo(() => rowFitsOf(tree, accepts, current), [tree, accepts, current]);
  const [onlyMatching, setOnlyMatchingState] = useState(readOnlyMatching);
  const setOnlyMatching = (choice: OnlyMatching): void => {
    setOnlyMatchingState(choice === 'on');
    writeOnlyMatching(choice);
  };
  const fitOf = (node: PickerNode): RowFit => fits.get(node) ?? 'pick';
  // Which entry each list of entries shows: the one the binding names, else the first.
  const [pages, setPages] = useState<EntryPages>(() => pagesOfPath(current));
  const [open, setOpen] = useState(() => {
    const start = new Set(ancestorsOf(current));
    // Nothing bound yet: open the first root that holds anything, so the panel
    // opens on data rather than on a list of closed names. Never a project
    // collection: it is a whole list of entries, the page does not read it
    // yet, and opened it buried the data that is in scope under its rows.
    // A chip on a root (`inline1`, `species`) opens nothing else above it.
    if (!start.size && current === undefined) {
      // Nor a data file the file does not import: it is not this file's data yet either.
      const first = (tree || []).find((node) => node.children?.length && node.section !== 'collections' && needOf(node) === undefined);
      if (first) {
        start.add(first.path);
        const page = entryPageOf(first, pages);
        if (page !== undefined) {
          start.add(entryPath(first.path, page.index));
        }
      }
    }
    return start;
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);
  const selectedId = useId();
  // Which path has been brought into view, so the list is scrolled once per
  // target: an entry read later still scrolls to its row when it arrives, and
  // scrolling by hand afterwards is never undone.
  const revealedRef = useRef<string | undefined>(undefined);

  // Open ON what the field is already bound to: the ancestors are expanded
  // above, and the row itself is brought into view here, centred. A path four
  // levels down is otherwise below the fold, which reads as the picker not
  // knowing what the chip was pointing at.
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = selectedRef.current;
    if (list === null || row === null || current === undefined || revealedRef.current === current) {
      return;
    }
    revealedRef.current = current;
    list.scrollTop = revealScrollTop(list, row);
  });

  // Enter in the search, before anything is typed, picks the row the picker
  // opened on, so the keyboard can keep a binding as the pointer can.
  const pickCurrent = (): boolean => {
    if (current === undefined) {
      return false;
    }
    const found = withRoots(tree).find(({ node }) => node.path === current);
    if (found === undefined || found.node.unbindable !== undefined || found.node.pickable === false) {
      return false;
    }
    if (fitOf(found.node) !== 'pick') {
      return false;
    }
    onPick(writtenPathOf([found.root], found.node.path), needOf(found.root));
    return true;
  };

  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) {
      return undefined;
    }
    return searchMatches(tree, needle);
  }, [needle, tree]);

  // A paged list opened, or stepped, onto an entry the app has not read asks
  // for it. After render rather than in the click, because a list opened on a
  // binding (`stats[2]…`) is open before anything is clicked. The app drops a
  // question already out, so asking again on a later render costs nothing.
  useEffect(() => {
    if (onExpand === undefined) {
      return;
    }
    for (const node of flatten(tree)) {
      const page = open.has(node.path) && node.query !== undefined ? entryPageOf(node, pages) : undefined;
      if (page !== undefined && shownEntryRows(node.path, node.children ?? [], page).unread) {
        onExpand(node, page.index);
      }
    }
  }, [tree, open, pages, onExpand]);

  const toggle = (node: PickerNode) => {
    // A collection nobody has looked at yet has no values until it is asked for.
    if (node.lazy) {
      onExpand?.(node, undefined);
    }
    const page = entryPageOf(node, pages);
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(node.path)) {
        next.delete(node.path);
      } else {
        next.add(node.path);
        // A list of entries opens onto its entry's fields: the entry row is
        // the only row beneath it, so leaving it closed is one more click
        // for nothing.
        if (page !== undefined) {
          next.add(entryPath(node.path, page.index));
        }
      }
      return next;
    });
  };

  const stepEntry = (node: PickerNode, step: -1 | 1) => {
    const page = entryPageOf(node, pages);
    assert(page !== undefined, 'DataPicker: only a list of entries is stepped');
    const index = steppedEntryIndex(page, step);
    setPages((previous) => ({ ...previous, [node.path]: index }));
    setOpen((previous) => new Set(previous).add(entryPath(node.path, index)));
  };

  const closeSettings = (): void => {
    setSettingsKey(undefined);
    // The search was hidden with the rest, so the keyboard goes back to where the picker starts.
    searchRef.current?.focus();
  };

  const toggleSection = (section: string): void => {
    setSections((previous) => {
      const next = new Set(previous);
      if (next.has(section)) {
        next.delete(section);
      } else {
        next.add(section);
      }
      return next;
    });
  };

  return {
    query,
    setQuery,
    sections,
    toggleSection,
    tree,
    open,
    pages,
    searchRef,
    listRef,
    selectedRef,
    selectedId,
    pickCurrent,
    matches,
    toggle,
    stepEntry,
    current,
    settingsKey,
    openSettings: setSettingsKey,
    closeSettings,
    keyOf: propSettings?.keyOf,
    fitOf,
    fits,
    acceptsKind: accepts,
    onlyMatching,
    setOnlyMatching,
    hideBlocked: accepts !== undefined && onlyMatching,
    acceptsReason: accepts === undefined ? undefined : acceptsReasonKey(accepts),
  };
}

type PickerState = ReturnType<typeof useDataPicker>;
interface RowProps {
  readonly node: PickerNode;
  readonly depth: number;
  /** Extra left padding for a root inside a nested part of its group, carried down to its rows. */
  readonly inset?: number;
  readonly showPath: boolean;
  readonly root: PickerNode | undefined;
  readonly state: PickerState;
  readonly onPick: DataPickerProps['onPick'];
  readonly onStepItem: DataPickerProps['onStepItem'];
}
function DataRow({ node, depth, inset = 0, showPath, root, state, onPick, onStepItem }: RowProps) {
  const translate = useTranslate();
  const translateRef = useTranslateRef();
  assert(depth <= LIMITS.treeDepthMax, 'DataPicker: render depth limit exceeded');
  const { open, pages, current, selectedRef, selectedId, toggle, stepEntry } = state;
  const expandable = !!node.children?.length || node.lazy;
  const isOpen = open.has(node.path);
  // An open list of entries shows one of them, with arrows to choose which;
  // closed, it says how many it holds like any other row.
  const page = isOpen ? entryPageOf(node, pages) : undefined;
  const shown = page === undefined ? undefined : shownEntryRows(node.path, node.children ?? [], page);
  const from = root || node;
  const isCurrent = node.path === current;
  const fit = state.fitOf(node);
  const passage = isPassage(node, fit);
  if (state.hideBlocked && fit === 'blocked') {
    return undefined;
  }
  return (
    <React.Fragment key={node.path}>
      <DataTreeRow
        depth={depth}
        inset={inset}
        label={showPath ? node.path : node.key}
        title={`${node.path} — ${rowReason(node, fit, state.acceptsReason, translate, translateRef)}`}
        detail={node.detailRef !== undefined ? translateRef(node.detailRef) : node.detail}
        expandable={expandable === true}
        open={isOpen}
        selected={isCurrent}
        tone={rowTone(node, fit)}
        check="selected-only"
        rowRef={isCurrent ? selectedRef : undefined}
        id={isCurrent && !showPath ? selectedId : undefined}
        lead={<DataRowLead node={node} depth={depth} />}
        // A loop hands its item one entry of a list, and the list has more
        // than one. These say which one is being read, and move it — so the
        // fields below are this service's, not always the first one's. The
        // row itself still picks the item, so the arrows stop the click.
        // They take the right edge in place of the item's field count,
        // which the open rows beneath already show.
        value={
          node.nav && onStepItem ? (
            <ItemNavigation path={node.path} nav={node.nav} onStepItem={onStepItem} />
          ) : page !== undefined ? (
            <ItemNavigation
              path={node.path}
              nav={page}
              label={shown === undefined ? undefined : itemLabelOf(shown.rows, entryPath(node.path, page.index))}
              onStepItem={(_path, step) => stepEntry(node, step)}
            />
          ) : node.note !== undefined ? (
            <span className="dp-val kind">{node.noteRef !== undefined ? translateRef(node.noteRef) : node.note}</span>
          ) : chipValueOfNode(node).kind === 'markup' ? (
            <MarkupValue preview={node.preview} />
          ) : (
            <PreviewValue preview={previewText(node, translate)} kind={treeKindLabel(node.kind, translate)} image={node.image} />
          )
        }
        end={state.keyOf !== undefined && <PropSettingsSlot propKey={settingsKeyOf(node, state.keyOf)} onOpen={state.openSettings} />}
        onToggle={() => toggle(node)}
        // The root carries what has to happen before this path means
        // anything — a collection the page doesn't read yet needs its query
        // written first. A row kept only so a list beneath it can be reached
        // opens instead of being chosen — there is no looping over an object.
        onPick={() => (passage ? toggle(node) : onPick(writtenPathOf([from], node.path), needOf(from)))}
      />
      {isOpen &&
        (shown !== undefined ? (
          <>
            {/* The pager chooses the item; its fields sit right under the list, with no row for the item between them. */}
            {pagedRows(shown.rows, page === undefined ? undefined : entryPath(node.path, page.index)).map((child) => (
              <DataRow
                key={child.path}
                node={child}
                depth={depth + 1}
                inset={inset}
                showPath={false}
                root={from}
                state={state}
                onPick={onPick}
                onStepItem={onStepItem}
              />
            ))}
            {shown.unread && (
              <div className="dp-loading" style={{ paddingInlineStart: dataRowIndentPx(depth + 1) + inset }}>
                {translate('props.dataPicker.reading')}
              </div>
            )}
          </>
        ) : node.children?.length ? (
          node.children.map((child) => (
            <DataRow
              key={child.path}
              node={child}
              depth={depth + 1}
              inset={inset}
              showPath={false}
              root={from}
              state={state}
              onPick={onPick}
              onStepItem={onStepItem}
            />
          ))
        ) : node.lazy ? (
          <div className="dp-loading" style={{ paddingInlineStart: dataRowIndentPx(depth + 1) + inset }}>
            {translate(node.noEntries === true ? 'contentUi.entry.noneYet' : 'props.dataPicker.reading')}
          </div>
        ) : undefined)}
    </React.Fragment>
  );
}
/**
 * The rows under a paged list: the chosen item's own fields in the item's place, so the list opens straight onto them (the
 * pager chooses the item, and every field's path still names it: `species[2].name`). An item with no fields (a word in a
 * list of words) is its own row. Rows kept for a binding the data lacks stay as they are.
 */
export function pagedRows<Row extends { readonly path: string; readonly children?: readonly Row[] | undefined }>(
  rows: readonly Row[],
  chosen: string | undefined,
): readonly Row[] {
  const out = rows.flatMap((row) => (row.path === chosen && row.children !== undefined && row.children.length > 0 ? row.children : [row]));
  assert(out.length >= rows.length - 1, 'pagedRows: only the chosen item gives way to its fields');
  return out;
}

// The words that name the chosen item beside the pager ("Dogs"), read from its label (dataSample.ts); none for an item
// read by its count.
function itemLabelOf(rows: readonly PickerNode[], chosen: string): string | undefined {
  const item = rows.find((row) => row.path === chosen);
  const preview = item?.preview ?? '';
  const quoted = /^"([\s\S]*)"$/.exec(preview);
  if (quoted === null) {
    return undefined;
  }
  return quoted[1] === '' ? undefined : quoted[1];
}

// Whether the picker shows only the rows its field can take, for this session: on unless the person turned it off.
const ONLY_MATCHING_KEY = 'stacki.dataPicker.onlyMatching';

function readOnlyMatching(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(ONLY_MATCHING_KEY) !== 'off';
  } catch {
    return true; // Storage refused (a sandboxed view): the default, on.
  }
}

/** Whether the picker shows only the rows its field can take. */
type OnlyMatching = 'on' | 'off';

function writeOnlyMatching(choice: OnlyMatching): void {
  try {
    globalThis.sessionStorage?.setItem(ONLY_MATCHING_KEY, choice);
  } catch {
    // Storage refused: the choice holds for this picker only.
  }
}

// "Only matching" at the end of the search row: a switch, its words beside it, the whole of it one target.
function OnlyMatchingSwitch({ on, onToggle }: { readonly on: boolean; readonly onToggle: () => void }) {
  const translate = useTranslate();
  const label = translate('props.dataPicker.onlyMatching');
  return (
    <span className="dp-only-matching" data-tooltip={translate('props.dataPicker.onlyMatchingHint')} onMouseDown={(event) => event.preventDefault()}>
      <span className="dp-only-matching-label" aria-hidden="true" onClick={onToggle}>
        {label}
      </span>
      <Switch label={label} checked={on} onToggle={onToggle} />
    </span>
  );
}

// How a row is drawn: a binding the data does not hold, a choice that cannot
// work here (an imported function, a value of a kind the field does not take),
// a row kept only for the way down, or a plain choice.
function rowTone(node: PickerNode, fit: RowFit): DataRowTone {
  if (node.missing === true) {
    return 'missing';
  }
  if (node.unbindable !== undefined) {
    return 'disabled';
  }
  if (fit === 'blocked') {
    return 'disabled';
  }
  // A row kept open to reach one that fits stays as bright as a choice: it is the way to one.
  return node.pickable === false ? 'path-only' : 'plain';
}

// Kept only so a row beneath it can be reached: a click opens it rather than choosing it.
function isPassage(node: PickerNode, fit: RowFit): boolean {
  if (node.pickable === false) {
    return true;
  }
  return fit === 'reach';
}

// What a row's tooltip says after its path: why it cannot be picked, else what kind of value it holds.
function rowReason(
  node: PickerNode,
  fit: RowFit,
  acceptsReason: MessageKey | undefined,
  translate: Translator,
  translateRef: (ref: TypedMessageRef) => string,
): string {
  if (node.unbindableRef !== undefined) {
    return translateRef(node.unbindableRef);
  }
  if (node.unbindable !== undefined) {
    return node.unbindable;
  }
  if (fit !== 'pick' && acceptsReason !== undefined) {
    return translate(acceptsReason);
  }
  return rowValueWords(node, translate, translateRef);
}

// What a row holds, in words for its tooltip: `buttons[0].href — /book`. Code the
// picker cannot run is shown as written; a row with no value says why (not set) or,
// last, what kind of value it is.
function rowValueWords(node: PickerNode, translate: Translator, translateRef: (ref: TypedMessageRef) => string): string {
  if (node.code !== undefined) {
    return node.code;
  }
  if (node.note !== undefined) {
    return node.noteRef === undefined ? node.note : translateRef(node.noteRef);
  }
  const preview = previewText(node, translate);
  assert(preview.length <= LIMITS.attrCharsMax, 'rowValueWords: a preview is bounded');
  if (preview === '') {
    return treeKindLabel(node.kind, translate);
  }
  // Words are shown quoted in the value column; the tooltip says them plainly.
  const quoted = /^"([\s\S]*)"$/.exec(preview);
  return quoted === null ? preview : (quoted[1] ?? '');
}

// Markup (an SVG, a piece of HTML) is code to the person reading it: its start, highlighted, in the value column.
function MarkupValue({ preview }: { readonly preview: string }) {
  // The preview is quoted, and clipped with an ellipsis after the quote is lost.
  const text = preview.replace(/^"/, '').replace(/"$/, '');
  assert(text.length <= LIMITS.attrCharsMax, 'MarkupValue: a preview is bounded');
  return (
    <span className="dp-val dp-markup">
      <CodeInline text={text} language="html" />
    </span>
  );
}

// What every row leads with, at every depth: a prop's kind on a prop, the CMS
// mark on a collection — a collection is a CMS collection to the person reading
// the list, as in the left rail, and its section heading carries Astro's — and
// a value's kind everywhere else, so `data`, `id` and `imageImports` inside an
// entry wear braces, quotes and brackets as a chip bound to them does.
function DataRowLead({ node, depth }: { readonly node: PickerNode; readonly depth: number }) {
  const translate = useTranslate();
  assert(depth >= 0, 'DataRowLead: depth is not negative');
  // A prop holding markup wears the markup icon its value earns, not its declared type's quotation marks.
  if (depth === 0 && node.section === 'props' && PROP_KIND_ICONS.has(node.kind) && chipValueOfNode(node).kind !== 'markup') {
    return <PropKindIcon node={node} />;
  }
  if (depth === 0 && node.section === 'collections') {
    return (
      <span
        className="dp-kind-icon"
        data-tooltip={translate('props.dataPicker.contentCollection')}
        aria-label={translate('props.dataPicker.contentCollection')}
      >
        <CmsIcon size={12} />
      </span>
    );
  }
  return <ValueKindIcon node={node} />;
}

// An image import's row leads with its picture, the image icon standing in until it has loaded.
function ImportRowIcon({ node, icon }: { readonly node: PickerNode; readonly icon: ReactNode }) {
  const allowed = useContext(ImportPicturePaths);
  const site = useContext(ImportedImageContext);
  const spec =
    node.importSpec ??
    (node.imageAddress === undefined ? undefined : imageAddressSpec(node.imageAddress, { projectPath: site.projectPath, fromFile: site.filePath }));
  return <ImportedThumb spec={spec} wanted={allowed.has(node.path)} icon={icon} />;
}

// Whether a row draws a picture in its icon's place: an image import, or an image the dev server sampled.
const drawsPicture = (node: PickerNode): boolean => node.importSpec !== undefined || node.imageAddress !== undefined;

// The end of every row of a picker that can open settings, filled only on a
// prop's: the slot is there either way, so showing the gear moves nothing and
// the column of values beside it stays one column.
function PropSettingsSlot({ propKey, onOpen }: { readonly propKey: string | undefined; readonly onOpen: (key: string) => void }) {
  const translate = useTranslate();
  return (
    <span className="dp-settings-slot">
      {propKey !== undefined && (
        <button
          type="button"
          className="dp-settings"
          aria-label={translate('props.dataPicker.editPropSettings', { name: propKey })}
          data-tooltip={translate('props.dataPicker.editSettings')}
          // Pressing it keeps the caret in the field, as pressing the row does.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            // The row picks on click; this opens settings and leaves the binding alone.
            event.stopPropagation();
            onOpen(propKey);
          }}
        >
          <GearIcon size={12} />
        </button>
      )}
    </span>
  );
}
// Roots in order, with a heading wherever the section changes — the
// collections at the foot are a different kind of thing from what is already
// in scope, and reading as one list would hide that.
function DataRoots({
  nodes,
  origin,
  folding,
  state,
  onPick,
  onStepItem,
}: {
  readonly nodes: readonly PickerNode[];
  readonly origin: DataOrigin | undefined;
  readonly folding: 'folded' | 'open';
  readonly state: PickerState;
  readonly onPick: DataPickerProps['onPick'];
  readonly onStepItem: DataPickerProps['onStepItem'];
}) {
  const translate = useTranslate();
  let section: string | undefined;
  let group: string | undefined;
  let part: string | undefined;
  return (nodes || []).map((node) => {
    const slot = slotOf(node);
    const previousSection = section;
    const sectionChanged = node.section !== undefined && node.section !== section;
    section = node.section || section;
    // A group's heading is drawn where the group starts. Every project data file shares one group.
    const groupChanged = slot.group !== undefined && slot.group !== group;
    const heads = groupChanged ? groupHeads(node, previousSection, origin, translate) : [];
    if (sectionChanged || groupChanged) {
      part = undefined;
    }
    group = slot.group ?? group;
    const keys = foldKeysOf(node, folding);
    // A folded group's rows are not drawn at all, so nothing in it can be reached until it is opened.
    const groupShown = keys.group === undefined || state.sections.has(keys.group);
    const partChanged = slot.part !== undefined && slot.part !== part;
    part = slot.part;
    const partShown = keys.part === undefined || state.sections.has(keys.part);
    const shown = groupShown && partShown;
    return (
      <React.Fragment key={`s:${node.path}`}>
        {heads.map((head) =>
          head.kind === 'part' ? (
            <DataSubsection key={`h:${head.heading}`} heading={head.heading} />
          ) : (
            <DataSection
              key={`h:${head.heading}`}
              heading={head.heading}
              tone={isComponentSection(head.section, origin) ? 'component' : 'source'}
              icon={<SectionIcon section={head.section} />}
              collapse={keys.group === undefined ? undefined : { open: groupShown, onToggle: () => state.toggleSection(keys.group ?? '') }}
              count={slot.group === PROJECT_FILES_GROUP ? rootCountOf(state.tree, PROJECT_FILES_GROUP) : undefined}
              title={slot.group === PROJECT_FILES_GROUP ? translate('props.dataPicker.section.projectFilesHint') : undefined}
            />
          ),
        )}
        {groupShown && partChanged && slot.part !== undefined && (
          <DataSection
            key={`p:${slot.part}`}
            nested
            heading={partHeading(node, translate) ?? slot.part}
            tone="source"
            icon={slot.partKind === 'file' ? <FileIcon size={11} className="dp-section-icon" /> : undefined}
            collapse={keys.part === undefined ? undefined : { open: partShown, onToggle: () => state.toggleSection(keys.part ?? '') }}
            count={rootCountOf(state.tree, slot.part)}
          />
        )}
        {shown && (
          <DataRow
            node={node}
            depth={0}
            inset={slot.part === undefined ? 0 : NESTED_INSET_PX}
            showPath={false}
            root={undefined}
            state={state}
            onPick={onPick}
            onStepItem={onStepItem}
          />
        )}
      </React.Fragment>
    );
  });
}

/** How far a root inside a nested part steps in from the group's own rows. */
const NESTED_INSET_PX = 10;

// The headings a group starts with. The project's unimported data files are one group under their own label,
// whichever file a root is in; every other group is headed by where its data lives (dataPickerModel.ts).
function groupHeads(node: PickerNode, section: string | undefined, origin: DataOrigin | undefined, translate: Translator): ReturnType<typeof sectionHeads> {
  if (slotOf(node).group === PROJECT_FILES_GROUP) {
    return [{ kind: 'group', heading: translate('props.dataPicker.section.projectFiles'), section: PROJECT_FILES_GROUP }];
  }
  return node.section === undefined ? [] : sectionHeads(node.section, section, origin, translate);
}

export { isSourceSection } from './dataPickerModel';

// The groups and parts that hold the binding the picker opens on start open, and the frontmatter's imported
// files start open because the page reads them already (dataPickerParts.ts).
function sectionsHolding(tree: readonly PickerNode[], current: string | undefined): ReadonlySet<string> {
  const steps = current === undefined ? [] : [...ancestorsOf(current), current];
  const sections = new Set<string>(startOpenKeys(tree));
  for (const node of tree) {
    if (steps.includes(node.path)) {
      const keys = foldKeysOf(node, 'folded');
      for (const key of [keys.group, keys.part]) {
        if (key !== undefined) {
          sections.add(key);
        }
      }
    }
  }
  assert(sections.size <= tree.length * 2 + 1, 'sectionsHolding: a group and a part per root at most');
  return sections;
}

// Where a section's data comes from, as a mark beside its heading: the
// component whose props these are, Astro for its content collections, or a
// file for a project data file.
function SectionIcon({ section }: { readonly section: string | undefined }) {
  if (section === 'props' || section === 'loop-component') {
    return <ElementComponentIcon size={11} className="dp-section-icon" />;
  }
  if (section === 'collections') {
    return <ContentCollectionIcon size={11} className="dp-section-icon" />;
  }
  // The page's own frontmatter variables wear the Frontmatter manager's Variables mark, never the CSS variables' one.
  if (section === 'frontmatter') {
    return <FrontmatterVariableIcon size={11} className="dp-section-icon" />;
  }
  if (section === PROJECT_DATA_SECTION || section === PROJECT_FILES_GROUP) {
    return <FileIcon size={11} className="dp-section-icon" />;
  }
  // A project data file is a file, marked as the Pages panel marks one; the
  // CMS mark stays with what the CMS holds (the collections' rows).
  if (dataFileOfSection(section) !== undefined) {
    return <FileIcon size={11} className="dp-section-icon" />;
  }
  return undefined;
}

function EntryNavigation({ entries }: { readonly entries: Entries }) {
  const translate = useTranslate();
  return (
    <div className="dp-entry">
      <button
        type="button"
        className="dp-step"
        data-tooltip={translate('props.dataPicker.previousEntry')}
        aria-label={translate('props.dataPicker.previousEntry')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => entries.onStep(-1)}
      >
        <ChevronLeftIcon size={12} />
      </button>
      <span className="dp-entry-label" data-tooltip={entries.label}>
        {entries.label}
      </span>
      <span className="dp-entry-count">
        {entries.index + 1}/{entries.count}
      </span>
      <button
        type="button"
        className="dp-step"
        data-tooltip={translate('props.dataPicker.nextEntry')}
        aria-label={translate('props.dataPicker.nextEntry')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => entries.onStep(1)}
      >
        <ChevronRightIcon size={12} />
      </button>
    </div>
  );
}

// What a component prop holds, as the icon its row leads with: words, a
// number, a switch, attributes, an image or a list of items. Other kinds have
// no icon of their own. The icons are the chips' own (src/ui/chipKind/chipIcons.tsx),
// so a prop's row and a chip bound to it wear the same one.
const PROP_KIND_ICONS: ReadonlyMap<string, { readonly kind: ChipKind; readonly title: MessageKey }> = new Map([
  ['string', { kind: 'text', title: 'props.dataPicker.kind.text' }],
  ['text', { kind: 'text', title: 'props.dataPicker.kind.text' }],
  ['enum', { kind: 'text', title: 'props.dataPicker.kind.text' }],
  ['number', { kind: 'number', title: 'props.dataPicker.kind.number' }],
  ['boolean', { kind: 'boolean', title: 'props.dataPicker.kind.switch' }],
  ['rest props', { kind: 'object', title: 'props.dataPicker.kind.attributes' }],
  ['image', { kind: 'image', title: 'props.dataPicker.kind.image' }],
  ['image url', { kind: 'image', title: 'props.dataPicker.kind.image' }],
  ['list', { kind: 'list', title: 'props.dataPicker.kind.list' }],
] as const);

function PropKindIcon({ node }: { readonly node: PickerNode }) {
  const translate = useTranslate();
  const shown = PROP_KIND_ICONS.get(node.kind);
  if (shown === undefined) {
    return undefined;
  }
  const Icon = CHIP_KIND_ICONS[shown.kind];
  const icon = <Icon size={11} />;
  // An image this instance passes is drawn as itself, the image icon standing in until it loads.
  return (
    <span className="dp-kind-icon" data-tooltip={translate(shown.title)} aria-label={translate(shown.title)} data-chip-kind={shown.kind}>
      {drawsPicture(node) ? <ImportRowIcon node={node} icon={icon} /> : icon}
    </span>
  );
}

// A value of the file or a loop's item, as the icon a chip bound to it shows: a
// list, an image, an object. A row whose kind is not known wears the neutral
// dashed mark, which claims nothing, so every name still starts in one column.
function ValueKindIcon({ node }: { readonly node: PickerNode }) {
  const translate = useTranslate();
  const found = chipValueOfNode(node);
  const value = isDecisive(found.kind) ? found : { kind: 'unknown' as const };
  const Icon = CHIP_KIND_ICONS[value.kind];
  const icon = <Icon size={11} />;
  return (
    <span className="dp-kind-icon" data-tooltip={chipKindWords(value, translate)} data-chip-kind={value.kind}>
      {drawsPicture(node) ? <ImportRowIcon node={node} icon={icon} /> : icon}
    </span>
  );
}

/**
 * The scroll position that centres `row` in `list`, or the current one when the
 * row is already in full view. Clamped to the list's own range.
 */
export function revealScrollTop(list: HTMLElement, row: HTMLElement): number {
  const listBox = list.getBoundingClientRect();
  const rowBox = row.getBoundingClientRect();
  if (rowBox.top >= listBox.top && rowBox.bottom <= listBox.bottom) {
    return list.scrollTop;
  }
  const centred = list.scrollTop + rowBox.top - listBox.top - Math.round((listBox.height - rowBox.height) / 2);
  const top = Math.min(Math.max(centred, 0), Math.max(list.scrollHeight - list.clientHeight, 0));
  assert(top >= 0, 'revealScrollTop: never above the list');
  return top;
}
