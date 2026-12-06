import { useTranslate } from '../../lib/i18n/useTranslate';
import { TreeDragRow, TreeDropGap, TreeDragHandle } from '../../ui/TreeDragDrop';
import React, { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createNavigatorSelectionStore, NavigatorSelectionContext } from './navigatorSelection';
import { assert } from '../../../shared/core/assert';
import type { NavigatorNode, DropLocation, DropTarget } from './structureModel';
import { allowDragEffect, clearDrag, setDrag } from '../../editor/dragState';
import { hidesChildRows, noteText } from '../../editor/treeSelection';
import { PseudoElementIcon, LayoutIcon, VariableTextSizeIcon } from '../../ui/Icons';
import { pureBindingPath } from '../../editor/bindingPath';
import NodeStatus from './NodeStatus';
import { defaultCollapsed, navigatorChildren, navigatorFamily, navigatorHost } from './structureModel';
import type { NavigatorFamily } from './structureModel';
import { navigatorHostsDrop } from './navigatorDrop';
import type { DropPlacement } from './dropPlacement';
import { isFragmentNode } from '../../editor/liveClasses';
import { labelsNode } from '../../../shared/page/leadingNote';
import { assertPseudoLayerHost } from '../../../shared/page/pseudoElements';
import { describeNode, truncate, type NodeDescription } from '../../ui/navigatorLabel';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import { highlightSegments } from '../../lib/searchText';
import { templateCodeOf, templateCodeOwnerKind, templateCodeRowId } from '../../editor/templateCodeRow';
import { TemplateCodeRow } from './TemplateCodeRow';
import { ItemRows, type NavigatorItemRow } from './ItemRows';

export interface StructureTreeContext {
  readonly clientMode?: boolean;
  readonly editRootId?: string | undefined;
  readonly canEdit: (id: string) => boolean;
  readonly selectedId: string | undefined;
  readonly emptyNodeIds?: ReadonlySet<string>;
  readonly hiddenNodeIds?: ReadonlySet<string>;
  readonly inertNodeIds?: ReadonlySet<string>;
  /** Elements whose ::before, and whose ::after, the canvas draws: rows of their own. */
  readonly pseudoNodeIds?: PseudoNodeIds;
  /** The pseudo-element row picked, when its element is the selection. */
  readonly selectedPseudo?: PseudoKind | undefined;
  readonly onSelectPseudo?: (id: string, pseudo: PseudoKind) => void;
  readonly liveClassesById?: ReadonlyMap<string, readonly string[]>;
  /** Labels that stand in for rows' own, by node id: the component canvas names its boxes by their captions. */
  readonly rowLabels?: ReadonlyMap<string, string>;
  /** Rows that stand in for a node's own, one per loop item it renders (ItemRows.tsx), by node id. */
  readonly itemRows?: ReadonlyMap<string, readonly NavigatorItemRow[]>;
  /** An item row was picked: its node, and which of the canvas's copies it is (undefined when it draws none). */
  readonly onSelectItem?: (id: string, occurrence: number | undefined) => void;
  /** An item row was double-clicked: open the component it is, as that copy. */
  readonly onOpenItem?: (id: string, occurrence: number) => void;
  readonly currentLayoutName: string;
  /** The search's folded words: rows draw them marked in their label. Absent when nothing is searched. */
  readonly highlightWords?: readonly string[];
  /** Rows that matched by their content, each with the matched words and a little context, by node id. */
  readonly searchSnippets?: ReadonlyMap<string, string>;
  readonly dropTarget: DropTarget | undefined;
  readonly setDropTarget: React.Dispatch<React.SetStateAction<DropTarget | undefined>>;
  /** The node a canvas drag is moving: its row is muted while the drag lasts (src/editor/canvasDragSession.ts). */
  readonly movingId?: string | undefined;
  readonly isCollapsed: (node: NavigatorNode) => boolean;
  readonly isDndPayload: (event: React.DragEvent<HTMLElement>) => boolean;
  readonly performDrop: (event: React.DragEvent<HTMLElement>, target: DropLocation) => void;
  /** What the drag in flight may do at a place: the placement rule's answer (dropPlacement.ts). */
  readonly placementFor: (location: DropLocation) => DropPlacement;
  /** The note the Navigator shows about the drop in flight: why a target refuses, or where it will land instead. */
  readonly noteDrop: (placement: DropPlacement) => void;
  readonly nodeById: (id: string) => NavigatorNode | undefined;
  readonly onSelect: (id: string) => void;
  readonly onHoverNode?: (id: string | undefined) => void;
  readonly onHoverPseudo?: (id: string, pseudo: PseudoKind) => void;
  readonly onOpenComponent?: (name: string, id: string) => void;
  readonly onOpenCode?: (id: string) => void;
  /** Draws a Code row first inside each loop whose callback runs code before its markup (TemplateCodeRow.tsx). */
  readonly templateCodeRows?: boolean;
  readonly toggleCollapse: (node: NavigatorNode) => void;
  readonly openContextMenu: (left: number, top: number, nodeId: string) => void;
  /**
   * What `isCollapsed` and `canEdit` answer from, given as data so a memoised row (sameRow) knows when their answers may
   * have changed: the person's folds, the rows a canvas drag holds open, and the tree an edit root is checked against.
   */
  readonly collapsedFrom?: unknown;
  readonly expandedFrom?: unknown;
  readonly editableFrom?: unknown;
}

export type PseudoKind = 'before' | 'after';

export interface PseudoNodeIds {
  readonly before: ReadonlySet<string>;
  readonly after: ReadonlySet<string>;
}

interface NodeListProps extends StructureTreeContext {
  readonly nodes: readonly NavigatorNode[];
  /** The list's parent; undefined for the page's root list. */
  readonly parentId: string | undefined;
  readonly depth: number;
}

export function NodeList(props: NodeListProps) {
  // The tree's root list holds the selection store its rows read (navigatorSelection.ts); nested lists share it.
  const store = useContext(NavigatorSelectionContext);
  if (store === undefined) {
    return <SelectionRoot {...props} />;
  }
  return <Rows {...props} />;
}

function SelectionRoot(props: NodeListProps) {
  const { selectedId, selectedPseudo } = props;
  const [store] = useState(() => createNavigatorSelectionStore({ selectedId, selectedPseudo }));
  // Published before paint: the rows whose answer changed redraw in the same frame as the panel.
  useLayoutEffect(() => store.set({ selectedId, selectedPseudo }), [store, selectedId, selectedPseudo]);
  return (
    <NavigatorSelectionContext.Provider value={store}>
      <Rows {...props} />
    </NavigatorSelectionContext.Provider>
  );
}

function Rows({ nodes, parentId, depth, ...context }: NodeListProps) {
  const { noteFor, folded } = foldedNotes(nodes);
  return (
    <>
      {nodes.map((node, index) =>
        folded.has(index) ? undefined : (
          <React.Fragment key={node.id}>
            <Gap parentId={parentId} index={noteFor.has(index) ? index - 1 : index} depth={depth} {...context} />
            {context.itemRows?.has(node.id) === true ? (
              <ItemRows
                nodeId={node.id}
                rows={context.itemRows.get(node.id) ?? []}
                indent={navigatorIndent(depth)}
                depth={depth}
                onSelect={context.onSelectItem ?? ((id) => context.onSelect(id))}
                onOpen={context.onOpenItem}
                onHover={context.onHoverNode}
              />
            ) : (
              <MemoTreeNode node={node} note={noteFor.get(index)} depth={depth} {...context} />
            )}
          </React.Fragment>
        ),
      )}
      {nodes.length > 0 && <Gap parentId={parentId} index={nodes.length} depth={depth} {...context} />}
    </>
  );
}

function foldedNotes(nodes: readonly NavigatorNode[]): {
  readonly noteFor: ReadonlyMap<number, NavigatorNode>;
  readonly folded: ReadonlySet<number>;
} {
  const noteFor = new Map<number, NavigatorNode>();
  const folded = new Set<number>();
  for (const [index, node] of nodes.entries()) {
    const next = nodes[index + 1];
    if (next !== undefined && labelsNode(node.kind, next.kind)) {
      noteFor.set(index + 1, node);
      folded.add(index);
    }
  }
  return { noteFor, folded };
}

interface GapProps extends StructureTreeContext {
  readonly parentId: string | undefined;
  readonly index: number;
  readonly depth: number;
}

function Gap(props: GapProps) {
  const { parentId, index, depth, dropTarget, setDropTarget, isDndPayload, performDrop } = props;
  const active = dropTarget?.kind === 'gap' && dropTarget.parentId === parentId && dropTarget.index === index;
  const parent = parentId === undefined ? undefined : props.nodeById(parentId);
  // A gap is a drop inside its parent, so the parent's own rule decides it too.
  const hosted = parent === undefined || navigatorHostsDrop(parent);
  const location = { parentId, index };
  // Read when the pointer moves, not when the row draws: the drag it asks about starts after the tree rendered.
  const placementNow = (): DropPlacement => (hosted ? props.placementFor(location) : { kind: 'open' });
  if (props.editRootId && (!parentId || !props.canEdit(parentId))) {
    return undefined;
  }
  if (props.clientMode && parentId === undefined) {
    return undefined;
  }
  return (
    <TreeDropGap
      layout="overlay"
      depth={depth}
      parent={parentId}
      index={index}
      behavior={{
        active,
        accepts: (event) => hosted && placementNow().kind !== 'refused' && isDndPayload(event),
        // A place that cannot take the drag but has a valid neighbour shows its indicator there, and the drop lands there.
        enter: () => {
          const placement = placementNow();
          props.noteDrop(placement);
          setDropTarget({ kind: 'gap', ...(placement.kind === 'snap' ? placement.to : location) });
        },
        drop: (event) => performDrop(event, location),
        refuse: () => props.noteDrop(placementNow()),
      }}
    />
  );
}

interface TreeNodeProps extends StructureTreeContext {
  readonly node: NavigatorNode;
  readonly note: NavigatorNode | undefined;
  readonly depth: number;
}

// Brings a row into view inside the tree's own scroller and nothing else.
// Why not `scrollIntoView`: it also scrolls every overflow ancestor, including
// the clipped panel shell, which slid the "Navigator" header out of sight when
// the selection moved. Only the `.panel-body` scroller moves here, and only
// when the row is outside it.
export function scrollRowIntoScroller(row: HTMLElement | undefined): void {
  const scroller = row?.closest<HTMLElement>('.panel-body');
  if (!row || !scroller) {
    return;
  }
  const scrollerBounds = scroller.getBoundingClientRect();
  const rowBounds = row.getBoundingClientRect();
  if (rowBounds.top < scrollerBounds.top) {
    scroller.scrollTop -= scrollerBounds.top - rowBounds.top;
  } else if (rowBounds.bottom > scrollerBounds.bottom) {
    scroller.scrollTop += rowBounds.bottom - scrollerBounds.bottom;
  }
}

// A row and its subtree render when their node changes or the data the rows draw from does, never for an edit
// elsewhere in the page: the tree is immutable, so an edit gives new objects only to the edited node and its ancestors,
// and one edit on a large page redraws a handful of rows instead of thousands (docs/perf/edit-latency.md, "Panel
// redraws"). Functions are alike: the Navigator hands its rows trampolines (memoPanel.tsx useTrampolined) that always
// act on the current page, and what the render-time ones answer from is in the data (collapsedFrom and the rest).
const MemoTreeNode = React.memo(TreeNode, sameRow);

// The selection is read by each row from the panel's store (navigatorSelection.ts), so it is no reason to redraw them all.
const SELECTION_KEYS: ReadonlySet<string> = new Set(['selectedId', 'selectedPseudo']);

function sameRow(previous: TreeNodeProps, next: TreeNodeProps): boolean {
  const keys = Object.keys(next);
  if (Object.keys(previous).length !== keys.length) {
    return false;
  }
  for (const key of keys) {
    if (SELECTION_KEYS.has(key)) {
      continue;
    }
    const before: unknown = Reflect.get(previous, key);
    const after: unknown = Reflect.get(next, key);
    if (before === after) {
      continue;
    }
    if (typeof before === 'function') {
      if (typeof after === 'function') {
        continue;
      }
    }
    return false;
  }
  return true;
}

type RowSelection = 'row' | 'before' | 'after' | 'code' | 'none';

// What of this row is selected: the row, one of its pseudo-element rows, its Code row, or nothing. A row redraws when
// this answer changes, whatever else is selected meanwhile.
function useRowSelection(nodeId: string): RowSelection {
  const store = useContext(NavigatorSelectionContext);
  assert(store !== undefined, 'A Navigator row is drawn inside its panel’s selection store');
  return useSyncExternalStore(store.subscribe, () => {
    const { selectedId, selectedPseudo } = store.get();
    if (selectedId === nodeId) {
      return selectedPseudo ?? 'row';
    }
    return selectedId === templateCodeRowId(nodeId) ? 'code' : 'none';
  });
}

function TreeNode(props: TreeNodeProps) {
  const translate = useTranslate();
  const { node, depth } = props;
  const context = treeContextFromRow(props);
  const rowRef = useRef<HTMLDivElement>(null);
  const selection = useRowSelection(node.id);
  const selected = selection === 'row' || selection === 'before' || selection === 'after';
  useEffect(() => {
    if (selected) {
      scrollRowIntoScroller(rowRef.current ?? undefined);
    }
  }, [selected]);
  const children = navigatorChildren(node);
  const host = navigatorHost(node);
  const listsChildren = children.length > 0 && !hidesChildRows(node, children);
  // A ::before sits above an element's children and an ::after below them, as
  // the browser draws them: rows of their own, so an element with one opens.
  const pseudos = pseudoKindsOf(node, props.pseudoNodeIds);
  // The code a loop or a function runs before its markup is its first row, so it opens like a node with children.
  const code = props.templateCodeRows === true ? templateCodeOf(node) : undefined;
  const showChildren = listsChildren || pseudos.length > 0 || code !== undefined;
  const view = nodeView(props, { children, host, showChildren, selected }, translate);
  const pseudoRow = (pseudo: PseudoKind): React.ReactNode =>
    pseudos.includes(pseudo) ? (
      <PseudoRow
        nodeId={node.id}
        pseudo={pseudo}
        depth={depth + 1}
        selected={selection === pseudo}
        onHover={(id, kind) => props.onHoverPseudo?.(id, kind)}
        onLeave={() => props.onHoverNode?.(undefined)}
        onSelect={props.onSelectPseudo ?? ((id) => props.onSelect(id))}
      />
    ) : undefined;
  const rowSelected = selection === 'row';
  return (
    <>
      <TreeRow {...props} {...view} selected={rowSelected} rowRef={rowRef} />
      {showChildren && !view.collapsed && (
        // The selected row's subtree sits in a tinted block under the row, so the
        // selection reads as one container. The tint follows the row's own colour.
        <div className={subtreeClassName({ rowSelected, family: navigatorFamily(node, { componentRow: view.component }) })}>
          {/* The guide drops from the parent's chevron; CSS shows it while the pointer is over the tree. */}
          <span className="structure-guide" aria-hidden="true" style={{ insetInlineStart: navigatorGuideLeft(depth) }} />
          {code !== undefined && (
            <TemplateCodeRow
              ownerId={node.id}
              host={templateCodeOwnerKind(node)}
              code={code}
              depth={depth + 1}
              indent={navigatorIndent(depth + 1)}
              selected={selection === 'code'}
              onSelect={props.onSelect}
              onOpenCode={props.onOpenCode}
            />
          )}
          {pseudoRow('before')}
          {listsChildren && <NodeList {...context} nodes={children} parentId={host.id} depth={depth + 1} />}
          {pseudoRow('after')}
        </div>
      )}
    </>
  );
}

// The ::before and ::after rows of `node`. Only an HTML element owns them: the
// canvas filters its report (src/app/model/canvasNodeStates.ts) and this row
// asserts it, so a loop, component or `img` that ever reached here would crash
// loudly instead of drawing a row the page has no box for.
function pseudoKindsOf(node: NavigatorNode, pseudoNodeIds: PseudoNodeIds | undefined): readonly PseudoKind[] {
  if (pseudoNodeIds === undefined) {
    return [];
  }
  const kinds: PseudoKind[] = [];
  if (pseudoNodeIds.before.has(node.id)) {
    kinds.push('before');
  }
  if (pseudoNodeIds.after.has(node.id)) {
    kinds.push('after');
  }
  for (const kind of kinds) {
    assertPseudoLayerHost(node, kind, 'Navigator');
  }
  return kinds;
}

// A pseudo-element: drawn by CSS, so it is selected (its element, with its
// selector in the Style panel) and never dragged, renamed or deleted.
function PseudoRow(props: {
  readonly nodeId: string;
  readonly pseudo: PseudoKind;
  readonly depth: number;
  readonly selected: boolean;
  readonly onHover: (id: string, pseudo: PseudoKind) => void;
  readonly onLeave: () => void;
  readonly onSelect: (id: string, pseudo: PseudoKind) => void;
}) {
  return (
    <div
      className={`structure-node is-pseudo${props.selected ? ' selected' : ''}`}
      data-pseudo-of={props.nodeId}
      data-pseudo={props.pseudo}
      data-depth={props.depth}
      style={{ paddingInlineStart: navigatorIndent(props.depth) }}
      onMouseEnter={() => props.onHover(props.nodeId, props.pseudo)}
      onMouseLeave={props.onLeave}
      onClick={(event) => {
        event.stopPropagation();
        props.onSelect(props.nodeId, props.pseudo);
      }}
    >
      <span className="drag-handle is-empty" aria-hidden="true" />
      <span className="icon">
        <PseudoElementIcon size={12} />
      </span>
      <span className="label">::{props.pseudo}</span>
    </div>
  );
}

function treeContextFromRow(props: TreeNodeProps): StructureTreeContext {
  return {
    clientMode: props.clientMode === true,
    selectedId: props.selectedId,
    editRootId: props.editRootId,
    canEdit: props.canEdit,
    ...(props.emptyNodeIds === undefined ? {} : { emptyNodeIds: props.emptyNodeIds }),
    ...(props.hiddenNodeIds === undefined ? {} : { hiddenNodeIds: props.hiddenNodeIds }),
    ...(props.inertNodeIds === undefined ? {} : { inertNodeIds: props.inertNodeIds }),
    ...(props.pseudoNodeIds === undefined ? {} : { pseudoNodeIds: props.pseudoNodeIds }),
    selectedPseudo: props.selectedPseudo,
    ...(props.onSelectPseudo === undefined ? {} : { onSelectPseudo: props.onSelectPseudo }),
    ...(props.liveClassesById === undefined ? {} : { liveClassesById: props.liveClassesById }),
    ...(props.rowLabels === undefined ? {} : { rowLabels: props.rowLabels }),
    ...(props.itemRows === undefined ? {} : { itemRows: props.itemRows }),
    ...(props.onSelectItem === undefined ? {} : { onSelectItem: props.onSelectItem }),
    ...(props.onOpenItem === undefined ? {} : { onOpenItem: props.onOpenItem }),
    currentLayoutName: props.currentLayoutName,
    ...(props.highlightWords === undefined ? {} : { highlightWords: props.highlightWords }),
    ...(props.searchSnippets === undefined ? {} : { searchSnippets: props.searchSnippets }),
    dropTarget: props.dropTarget,
    setDropTarget: props.setDropTarget,
    movingId: props.movingId,
    isCollapsed: props.isCollapsed,
    isDndPayload: props.isDndPayload,
    performDrop: props.performDrop,
    placementFor: props.placementFor,
    noteDrop: props.noteDrop,
    nodeById: props.nodeById,
    onSelect: props.onSelect,
    ...(props.onHoverNode === undefined ? {} : { onHoverNode: props.onHoverNode }),
    ...(props.onHoverPseudo === undefined ? {} : { onHoverPseudo: props.onHoverPseudo }),
    ...(props.onOpenComponent === undefined ? {} : { onOpenComponent: props.onOpenComponent }),
    ...(props.onOpenCode === undefined ? {} : { onOpenCode: props.onOpenCode }),
    ...(props.templateCodeRows === undefined ? {} : { templateCodeRows: props.templateCodeRows }),
    toggleCollapse: props.toggleCollapse,
    openContextMenu: props.openContextMenu,
    collapsedFrom: props.collapsedFrom,
    expandedFrom: props.expandedFrom,
    editableFrom: props.editableFrom,
  };
}

interface NodeView {
  readonly children: readonly NavigatorNode[];
  readonly host: NavigatorNode;
  readonly showChildren: boolean;
  readonly canHostChildren: boolean;
  readonly collapsed: boolean;
  readonly component: boolean;
  readonly fragment: boolean;
  readonly layout: boolean;
  readonly selected: boolean;
  readonly dropInto: boolean;
  readonly moving: boolean;
  readonly description: NodeDescription;
  readonly hint: string | undefined;
}

function nodeView(props: TreeNodeProps, shape: Pick<NodeView, 'children' | 'host' | 'showChildren' | 'selected'>, translate: Translator): NodeView {
  const { children, host, showChildren, selected } = shape;
  const { node } = props;
  const fragment = isFragmentNode(node);
  const layout = node.id === 'layout';
  const component = node.kind === 'component' && !node.dynamicTag && !fragment;
  let description = describeNode(node, props.liveClassesById?.get(node.id), translate);
  const ownLabel = props.rowLabels?.get(node.id);
  if (ownLabel !== undefined) {
    description = { ...description, label: ownLabel };
  }
  let hint: string | undefined;
  if (layout) {
    const label = node.kind === 'component' || node.kind === 'element' ? node.name : '';
    description = { icon: <LayoutIcon size={13} />, label: label || props.currentLayoutName };
    hint = props.currentLayoutName && props.currentLayoutName !== description.label ? props.currentLayoutName : undefined;
  }
  return {
    children,
    host,
    showChildren,
    canHostChildren: navigatorHostsDrop(node),
    collapsed: props.isCollapsed(node),
    component,
    fragment,
    layout,
    selected,
    dropInto: props.dropTarget?.kind === 'into' && props.dropTarget.intoId === node.id,
    moving: props.movingId === node.id,
    description,
    hint,
  };
}

interface TreeRowProps extends TreeNodeProps, NodeView {
  readonly rowRef: React.RefObject<HTMLDivElement>;
}

function TreeRow(props: TreeRowProps) {
  const translate = useTranslate();
  const { node, description } = props;
  // A pure `{a.b}` is a data binding: its row reads as its plain path, no braces and no chip (text never wears a chip here).
  const bindingPath = node.kind === 'expr' ? pureBindingPath(node.value) : undefined;
  const handlers = treeRowHandlers(props);
  return (
    <TreeDragRow
      ref={props.rowRef}
      data-node-id={node.id}
      aria-disabled={!props.canEdit(node.id)}
      data-tooltip={props.fragment ? fragmentTitle : undefined}
      className={rowClassName(props)}
      data-depth={props.depth}
      style={{ paddingInlineStart: navigatorIndent(props.depth) }}
      dropBehavior={treeRowDropBehavior(props)}
      draggable={
        props.rowLabels === undefined &&
        props.canEdit(node.id) &&
        node.id !== props.editRootId &&
        !(props.clientMode && node.id === 'layout') &&
        node.kind !== 'chunk-group' &&
        node.kind !== 'branch'
      }
      {...handlers}
    >
      <TreeDragHandle {...(props.showChildren ? { expansion: { collapsed: props.collapsed, toggle: () => props.toggleCollapse(node) } } : {})} />
      <span className="icon">{bindingPath === undefined ? description.icon : <VariableTextSizeIcon size={12} />}</span>
      <RowLabel
        node={node}
        label={description.label}
        highlightWords={props.highlightWords}
        snippet={props.searchSnippets?.get(node.id)}
        note={props.note}
        {...(description.title === undefined ? {} : { title: description.title })}
        {...(bindingPath === undefined ? {} : { bindingPath })}
      />
      {props.hint && (
        <span className="prop-preview" data-tooltip={translate('structure.row.imported', { file: `${props.hint}.astro` })}>
          {props.hint}
        </span>
      )}
      <NodeStatus
        node={node}
        rendersNothing={props.emptyNodeIds?.has(node.id) ?? false}
        hidden={props.hiddenNodeIds?.has(node.id) ?? false}
        inert={props.inertNodeIds?.has(node.id) ?? false}
      />
    </TreeDragRow>
  );
}

function treeRowHandlers(props: TreeRowProps) {
  const { node } = props;
  return {
    onDragStart: (event: React.DragEvent<HTMLDivElement>): void => {
      // A list of named rows (the component canvas's boxes) is generated, not a file: its rows never move.
      if (props.rowLabels !== undefined || !props.canEdit(node.id) || node.id === props.editRootId || (props.clientMode && node.id === 'layout')) {
        event.preventDefault();
        return;
      }
      event.stopPropagation();
      event.dataTransfer.setData('avb/node', node.id);
      allowDragEffect(event.dataTransfer, 'move');
      const tag = 'name' in node ? node.name : undefined;
      setDrag({
        kind: 'node',
        id: node.id,
        nodeKind: node.kind,
        ...(tag === undefined ? {} : { tag }),
      });
    },
    onDragEnd: (): void => {
      clearDrag();
      props.setDropTarget(undefined);
    },
    onClick: (event: React.MouseEvent<HTMLDivElement>): void => {
      event.stopPropagation();
      props.onSelect(node.id);
    },
    onDoubleClick: (event: React.MouseEvent<HTMLDivElement>): void => {
      if (!props.canEdit(node.id) || props.editRootId) {
        return;
      }
      // A <script> or <style> is code, not markup: it opens in the code editor.
      if (node.kind === 'raw') {
        openCode(event, props);
      } else {
        openComponent(event, props);
      }
    },
    onMouseEnter: (): void => props.onHoverNode?.(node.id),
    onMouseLeave: (): void => props.onHoverNode?.(undefined),
    onContextMenu: (event: React.MouseEvent<HTMLDivElement>): void => {
      event.preventDefault();
      event.stopPropagation();
      props.openContextMenu(event.clientX, event.clientY, node.id);
    },
  };
}

// The row's own id is passed on: its click has only just asked for the
// selection, which still names the previous row when the double-click lands.
function openCode(event: React.MouseEvent<HTMLDivElement>, props: TreeRowProps): void {
  if (!props.onOpenCode) {
    return;
  }
  event.stopPropagation();
  props.onOpenCode(props.node.id);
}

function openComponent(event: React.MouseEvent<HTMLDivElement>, props: TreeRowProps): void {
  const { node } = props;
  if (!props.component || (node.kind === 'component' && node.astroAsset)) {
    return;
  }
  if (!props.onOpenComponent || !('name' in node)) {
    return;
  }
  event.stopPropagation();
  props.onOpenComponent(node.name, node.id);
}

function treeRowDropBehavior(props: TreeRowProps) {
  const location = { parentId: props.host.id, index: props.children.length };
  const hosted = props.canEdit(props.node.id) && props.canHostChildren;
  const placementNow = (): DropPlacement => (hosted ? props.placementFor(location) : { kind: 'open' });
  return {
    active: props.dropInto,
    accepts: (event: React.DragEvent<HTMLDivElement>) => hosted && placementNow().kind !== 'refused' && props.isDndPayload(event),
    enter: () => {
      const placement = placementNow();
      props.noteDrop(placement);
      props.setDropTarget(placement.kind === 'snap' ? { kind: 'gap', ...placement.to } : { kind: 'into', intoId: props.node.id });
    },
    drop: (event: React.DragEvent<HTMLDivElement>) => props.performDrop(event, location),
    refuse: () => props.noteDrop(placementNow()),
  };
}

function RowLabel({
  node,
  label,
  note,
  bindingPath,
  title,
  highlightWords,
  snippet,
}: {
  readonly node: NavigatorNode;
  readonly label: string;
  readonly highlightWords: readonly string[] | undefined;
  readonly snippet: string | undefined;
  readonly title?: string;
  readonly note: NavigatorNode | undefined;
  readonly bindingPath?: string;
}) {
  const noteValue = note?.kind === 'comment' ? note.value : undefined;
  return (
    <span className="label" data-tooltip={title} style={node.kind === 'text' ? { fontWeight: 400, fontStyle: 'italic' } : {}}>
      <MarkedLabel label={bindingPath ?? label} words={highlightWords} />
      {snippet !== undefined && (
        <span className="node-note" data-tooltip={snippet}>
          {' / '}
          <MarkedLabel label={snippet} words={highlightWords} />
        </span>
      )}
      {noteValue !== undefined && (
        <span className="node-note" data-tooltip={noteValue.trim()}>
          {' / '}
          <MarkedLabel label={truncate(noteText(noteValue).replace(/\s+/g, ' '), 44)} words={highlightWords} />
        </span>
      )}
    </span>
  );
}

// The row's label with the search's words marked; without a search it is the plain text, as before.
function MarkedLabel({ label, words }: { readonly label: string; readonly words: readonly string[] | undefined }) {
  if (words === undefined) {
    return <>{label}</>;
  }
  return (
    <>
      {highlightSegments(label, words).map((segment, position) =>
        segment.hit ? (
          <mark key={position} className="search-hit">
            {segment.text}
          </mark>
        ) : (
          <React.Fragment key={position}>{segment.text}</React.Fragment>
        ),
      )}
    </>
  );
}

function rowClassName(view: NodeView & { readonly node: NavigatorNode }): string {
  const family = navigatorFamily(view.node, { componentRow: view.component });
  return [
    'structure-node',
    family === undefined ? '' : `is-${family}`,
    view.layout ? 'layout-node' : '',
    isSlotRow(view.node) ? 'is-slot' : '',
    view.selected ? 'selected' : '',
    view.moving ? 'is-moving' : '',
  ].join(' ');
}

// A `<slot>` shows the host page's content, which this file cannot pick: hovering its row reads muted (styles.css).
function isSlotRow(node: NavigatorNode): boolean {
  return node.kind === 'element' && node.name === 'slot';
}

const fragmentTitle = 'Inline group in this file. Expand it to edit its children; there is no separate file to open.';

export { defaultCollapsed };

// Only the selected row's subtree is tinted, in its row's own family (component green, loops and
// conditions one flow purple); plain markup takes the accent. The class is `is-<family>`, the one the row carries.
function subtreeClassName(row: { readonly rowSelected: boolean; readonly family: NavigatorFamily | undefined }): string {
  if (row.rowSelected) {
    // i18n-ignore: CSS class names, not text.
    return row.family === undefined ? 'structure-children structure-subtree' : `structure-children structure-subtree is-${row.family}`;
  }
  return 'structure-children';
}

// The indent step lives in CSS (`--navigator-indent` in styles.css), so the
// navigator's density is tuned in one stylesheet, not in TSX.
function navigatorIndent(depth: number): string {
  return `calc(var(--navigator-row-padding) + ${depth} * var(--navigator-indent))`;
}

// The guide runs under the centre of the parent row's chevron: the row's left
// padding, its 1px border, then half the 18px handle less its -4px margin.
function navigatorGuideLeft(depth: number): string {
  return `calc(${navigatorIndent(depth)} + 6px)`;
}
