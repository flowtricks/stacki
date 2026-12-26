// The Files editor's change markers, as VS Code's quick diff draws them: a bar in the gutter beside every line changed
// since the last commit (orange for modified lines, green for added ones, a red wedge where lines were deleted), and,
// when a bar is clicked, a panel under the change with its old and new lines, to revert it or step to the next one.
//
// The comparison is fileChanges.ts's, made against the committed text the editor is handed (`setCommitted`), in the
// editor's own terms (CodeEditor's `codeViewOf`), so indentation the editor shows as tabs is not a change. It is made
// again a moment after typing stops, so a keystroke never waits for it; until then the markers stay where they were,
// and anything that acts on a change (revert, next, a click) compares again first, so it never acts on old lines.
//
// The same changes are marked along the scrollbar when the file is long enough to scroll (fileChangeOverview.ts).
//
// The panel is a block widget whose element React fills through a portal (FileChangePanel.tsx), so it keeps the app's
// context: language, tooltips. The bridge is how the two meet: the widget publishes its element and its change, and
// the React side subscribes. Its height is set here, from the row count, so the editor knows it before React draws.
import { Prec, RangeSet, StateEffect, StateField, type ChangeSpec, type EditorState, type Extension, type Range, type Text } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, WidgetType, gutter, keymap, type DecorationSet } from '@codemirror/view';
import { assert } from '../../../shared/core/assert';
import type { DiffRow } from '../../lib/lineDiff';
import {
  changeAtLine,
  compareWithCommitted,
  lineWithin,
  markerLine,
  panelRows,
  revertOf,
  type FileChangeKind,
  type FileChangeRevert,
  type FileComparison,
} from './fileChanges';
import { fileChangeOverview } from './fileChangeOverview';

/** The panel's measures; files.css draws the same ones (.files-change-panel). */
export const FILE_CHANGE_PANEL = {
  /** The 27px head and the 1px line under it (`.history-diff-scroll`'s top border). */
  headHeightPx: 28,
  rowHeightPx: 20,
  /** Rows shown before the panel scrolls: a long change does not push the rest of the file out of sight. */
  rowsShownMax: 12,
  /** Top and bottom borders together. */
  bordersPx: 2,
  /** How long after the last keystroke the text is compared again. */
  compareDelayMs: 150,
} as const satisfies Record<string, number>;

/** What the panel draws and what its buttons do, published by the widget for the React side. */
export interface FileChangePanelState {
  readonly host: HTMLElement;
  readonly rows: readonly DiffRow[];
  readonly kind: FileChangeKind;
  /** This change's place among the file's changes, from 0. */
  readonly index: number;
  readonly count: number;
  readonly revert: () => void;
  readonly step: (direction: 'next' | 'previous') => void;
  readonly close: () => void;
}

export interface FileChangeBridge {
  readonly extension: Extension;
  /** The committed text in the editor's terms, or undefined when there is nothing to compare with. */
  readonly setCommitted: (text: string | undefined) => void;
  readonly panel: () => FileChangePanelState | undefined;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createFileChangeBridge(): FileChangeBridge {
  let committed: string | undefined;
  let panel: FileChangePanelState | undefined;
  const listeners = new Set<() => void>();
  const views = new Set<EditorView>();
  // React hears of a change after the editor's update is over, never in the middle of one.
  const notify = (): void => {
    queueMicrotask(() => {
      for (const listener of listeners) {
        listener();
      }
    });
  };
  const host: PanelHost = {
    show: (state) => {
      panel = state;
      notify();
    },
    hide: (element) => {
      if (panel?.host === element) {
        panel = undefined;
        notify();
      }
    },
  };
  const plugin = ViewPlugin.define((view) => {
    views.add(view);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delayMs: number): void => {
      clearTimeout(timer);
      timer = setTimeout(() => compareNow(view), delayMs);
    };
    // A text already read before the editor existed is handed over once the editor's first update is done.
    if (committed !== undefined) {
      const first = committed;
      queueMicrotask(() => view.dispatch({ effects: committedSet.of(first) }));
    }
    return {
      update: (update) => {
        if (update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(committedSet)))) {
          schedule(0);
        } else if (update.docChanged) {
          schedule(FILE_CHANGE_PANEL.compareDelayMs);
        }
        // A resized editor, or a gutter grown by a digit, changes the width an open panel fits.
        if (update.geometryChanged && panel !== undefined && view.dom.contains(panel.host)) {
          fitPanel(panel.host, view);
        }
      },
      destroy: () => {
        clearTimeout(timer);
        views.delete(view);
      },
    };
  });
  return {
    extension: [markersField, plugin, changeGutter, changeOverview, panelDecorations(host), closeKey],
    setCommitted: (text) => {
      committed = text;
      for (const view of views) {
        view.dispatch({ effects: committedSet.of(text) });
      }
    },
    panel: () => panel,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface MarkersState {
  readonly committed: string | undefined;
  readonly comparison: FileComparison | undefined;
  /** The text the comparison was made from: a newer text waits for the next comparison. */
  readonly compared: Text | undefined;
  /** The marker line of the change whose panel is open. */
  readonly open: number | undefined;
}

const committedSet = StateEffect.define<string | undefined>();
const comparisonSet = StateEffect.define<{ readonly comparison: FileComparison | undefined; readonly compared: Text }>();
const openSet = StateEffect.define<number | undefined>();

const markersField = StateField.define<MarkersState>({
  create: () => ({ committed: undefined, comparison: undefined, compared: undefined, open: undefined }),
  update: (value, transaction) => {
    let next = value;
    // An open panel follows its change while lines are typed above it.
    if (transaction.docChanged && next.open !== undefined) {
      const before = transaction.startState.doc;
      const line = before.line(Math.min(next.open, before.lines));
      next = { ...next, open: transaction.state.doc.lineAt(transaction.changes.mapPos(line.from)).number };
    }
    for (const effect of transaction.effects) {
      if (effect.is(committedSet)) {
        next =
          effect.value === undefined
            ? { committed: undefined, comparison: undefined, compared: undefined, open: undefined }
            : { ...next, committed: effect.value };
      } else if (effect.is(comparisonSet)) {
        next = { ...next, comparison: effect.value.comparison, compared: effect.value.compared, open: reopened(effect.value.comparison, next.open) };
      } else if (effect.is(openSet)) {
        next = { ...next, open: effect.value };
      }
    }
    return next;
  },
});

/** The open change after a new comparison: the one now at the same line, or none when that change is gone. */
function reopened(comparison: FileComparison | undefined, open: number | undefined): number | undefined {
  if (comparison === undefined || open === undefined) {
    return undefined;
  }
  const index = changeAtLine(comparison.changes, open);
  const change = index === undefined ? undefined : comparison.changes[index];
  return change === undefined ? undefined : markerLine(change);
}

function compareNow(view: EditorView): void {
  const { committed } = view.state.field(markersField);
  const comparison = committed === undefined ? undefined : compareWithCommitted(committed, view.state.doc.toString());
  view.dispatch({ effects: comparisonSet.of({ comparison, compared: view.state.doc }) });
}

/** The comparison of the text as it is now, made again when typing has moved past the held one. */
function freshComparison(state: EditorState): FileComparison | undefined {
  const value = state.field(markersField);
  if (value.committed === undefined) {
    return undefined;
  }
  if (value.compared === state.doc) {
    return value.comparison;
  }
  return compareWithCommitted(value.committed, state.doc.toString());
}

// ---------------------------------------------------------------------------
// Gutter
// ---------------------------------------------------------------------------

type MarkerEdge = 'line' | 'top' | 'bottom';

class ChangeMarker extends GutterMarker {
  constructor(
    private readonly kind: FileChangeKind,
    private readonly edge: MarkerEdge,
  ) {
    super();
  }

  override eq(other: GutterMarker): boolean {
    return other instanceof ChangeMarker && other.kind === this.kind && other.edge === this.edge;
  }

  override toDOM(): Node {
    const element = document.createElement('span');
    element.className = `cm-file-change cm-file-change-${this.kind} cm-file-change-${this.edge}`;
    return element;
  }
}

const MARKERS = {
  added: new ChangeMarker('added', 'line'),
  modified: new ChangeMarker('modified', 'line'),
  deletedTop: new ChangeMarker('deleted', 'top'),
  deletedBottom: new ChangeMarker('deleted', 'bottom'),
} as const;

const changeGutter = gutter({
  class: 'cm-file-changes',
  markers: (view) => gutterMarkers(view.state),
  domEventHandlers: {
    mousedown: (view, block) => {
      const comparison = freshComparison(view.state);
      if (comparison === undefined) {
        return false;
      }
      const index = changeAtLine(comparison.changes, view.state.doc.lineAt(block.from).number);
      const change = index === undefined ? undefined : comparison.changes[index];
      if (change === undefined) {
        return false;
      }
      const target = markerLine(change);
      const open = view.state.field(markersField).open;
      view.dispatch({
        effects: [comparisonSet.of({ comparison, compared: view.state.doc }), openSet.of(open === target ? undefined : target)],
      });
      return true;
    },
  },
});

function gutterMarkers(state: EditorState): RangeSet<GutterMarker> {
  const { comparison } = state.field(markersField);
  const markers: Range<GutterMarker>[] = [];
  if (comparison === undefined) {
    return RangeSet.of(markers);
  }
  const text = state.doc;
  for (const change of comparison.changes) {
    if (change.kind === 'deleted') {
      const marker = change.lineFirst === 0 ? MARKERS.deletedTop : MARKERS.deletedBottom;
      markers.push(marker.range(text.line(lineWithin(text, markerLine(change))).from));
    } else {
      // Lines past the end belong to a comparison typing has outrun; the next one draws them right.
      const last = Math.min(change.lineLast, text.lines);
      for (let line = change.lineFirst; line <= last; line++) {
        markers.push(MARKERS[change.kind].range(text.line(line).from));
      }
    }
  }
  return RangeSet.of(markers, true);
}

// The same comparison along the scrollbar, for the changes that are out of view.
const changeOverview = fileChangeOverview((state) => state.field(markersField).comparison?.changes);

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

interface PanelHost {
  readonly show: (state: FileChangePanelState) => void;
  readonly hide: (element: HTMLElement) => void;
}

class ChangePanelWidget extends WidgetType {
  constructor(
    private readonly host: PanelHost,
    private readonly comparison: FileComparison,
    private readonly index: number,
  ) {
    super();
  }

  override eq(other: ChangePanelWidget): boolean {
    return other.comparison === this.comparison && other.index === this.index;
  }

  override get estimatedHeight(): number {
    return panelHeightPx(panelRows(this.comparison, this.index).length);
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = document.createElement('div');
    element.className = 'files-change-panel';
    this.publish(element, view);
    return element;
  }

  override updateDOM(element: HTMLElement, view: EditorView): boolean {
    this.publish(element, view);
    return true;
  }

  override destroy(element: HTMLElement): void {
    this.host.hide(element);
  }

  // Clicks, keys and selection inside the panel are the panel's, not the editor's.
  override ignoreEvent(): boolean {
    return true;
  }

  private publish(element: HTMLElement, view: EditorView): void {
    const change = this.comparison.changes[this.index];
    assert(change !== undefined, 'ChangePanelWidget: the change exists');
    const rows = panelRows(this.comparison, this.index);
    element.style.height = `${panelHeightPx(rows.length)}px`;
    fitPanel(element, view);
    this.host.show({
      host: element,
      rows,
      kind: change.kind,
      index: this.index,
      count: this.comparison.changes.length,
      revert: () => revertOpen(view),
      step: (direction) => stepOpen(view, direction),
      close: () => {
        view.dispatch({ effects: openSet.of(undefined) });
        view.focus();
      },
    });
  }
}

// The panel is as wide as the part of the editor in view and pinned beside the gutter (`position: sticky`,
// files.css), as VS Code's is. A block widget is otherwise as wide as the longest line, which can put its buttons far
// out of sight to the right. Left is physical: code reads left to right whatever the interface language.
function fitPanel(element: HTMLElement, view: EditorView): void {
  view.requestMeasure({
    read: (editor) => {
      const gutters = editor.dom.querySelector('.cm-gutters');
      const gutterWidthPx = gutters instanceof HTMLElement ? gutters.offsetWidth : 0;
      return { leftPx: gutterWidthPx, widthPx: Math.max(0, editor.scrollDOM.clientWidth - gutterWidthPx) };
    },
    write: (fit) => {
      element.style.left = `${fit.leftPx}px`;
      element.style.width = `${fit.widthPx}px`;
    },
  });
}

export function panelHeightPx(rowCount: number): number {
  assert(Number.isSafeInteger(rowCount), 'panelHeightPx: a row count is an integer');
  assert(rowCount > 0, 'panelHeightPx: a change has rows');
  return FILE_CHANGE_PANEL.headHeightPx + Math.min(rowCount, FILE_CHANGE_PANEL.rowsShownMax) * FILE_CHANGE_PANEL.rowHeightPx + FILE_CHANGE_PANEL.bordersPx;
}

function panelDecorations(host: PanelHost): Extension {
  return EditorView.decorations.compute([markersField], (state): DecorationSet => {
    const { comparison, open } = state.field(markersField);
    if (comparison === undefined || open === undefined) {
      return Decoration.none;
    }
    const index = comparison.changes.findIndex((change) => markerLine(change) === open);
    const change = comparison.changes[index];
    if (change === undefined) {
      return Decoration.none;
    }
    const text = state.doc;
    const widget = new ChangePanelWidget(host, comparison, index);
    // Lines deleted from the top of the file have no line above them: the panel opens above the first line.
    if (change.kind === 'deleted' && change.lineFirst === 0) {
      return Decoration.set([Decoration.widget({ widget, block: true, side: -1 }).range(0)]);
    }
    const line = text.line(lineWithin(text, change.kind === 'deleted' ? change.lineFirst : change.lineLast));
    return Decoration.set([Decoration.widget({ widget, block: true, side: 1 }).range(line.to)]);
  });
}

function openIndex(state: EditorState, comparison: FileComparison): number | undefined {
  const { open } = state.field(markersField);
  return open === undefined ? undefined : changeAtLine(comparison.changes, open);
}

function revertOpen(view: EditorView): void {
  const comparison = freshComparison(view.state);
  const index = comparison === undefined ? undefined : openIndex(view.state, comparison);
  if (comparison === undefined || index === undefined) {
    return;
  }
  view.dispatch({
    changes: revertChange(view.state.doc, revertOf(comparison, index), view.state.lineBreak),
    effects: openSet.of(undefined),
    userEvent: 'revert',
  });
  view.focus();
}

function stepOpen(view: EditorView, direction: 'next' | 'previous'): void {
  const comparison = freshComparison(view.state);
  const index = comparison === undefined ? undefined : openIndex(view.state, comparison);
  if (comparison === undefined || index === undefined) {
    return;
  }
  const count = comparison.changes.length;
  // Past the last change is the first one again, as in VS Code.
  const target = comparison.changes[(index + (direction === 'next' ? 1 : count - 1)) % count];
  assert(target !== undefined, 'stepOpen: the next change exists');
  const line = markerLine(target);
  view.dispatch({
    effects: [
      comparisonSet.of({ comparison, compared: view.state.doc }),
      openSet.of(line),
      EditorView.scrollIntoView(view.state.doc.line(lineWithin(view.state.doc, line)).from, { y: 'center' }),
    ],
  });
}

/** The edit that puts a change's committed lines back, in the editor's positions. */
export function revertChange(text: Text, revert: FileChangeRevert, lineBreak: string): ChangeSpec {
  switch (revert.kind) {
    case 'insert': {
      const inserted = revert.lines.join(lineBreak);
      if (revert.lineAfter === 0) {
        // An empty text takes the lines without a break after them: there is no line for the break to end.
        return { from: 0, insert: text.length === 0 ? inserted : `${inserted}${lineBreak}` };
      }
      return { from: text.line(lineWithin(text, revert.lineAfter)).to, insert: `${lineBreak}${inserted}` };
    }
    case 'replace': {
      const first = text.line(lineWithin(text, revert.lineFirst));
      const last = text.line(lineWithin(text, revert.lineLast));
      if (revert.lines.length > 0) {
        return { from: first.from, to: last.to, insert: revert.lines.join(lineBreak) };
      }
      // Removing whole lines takes one line break with them: the one after them, or before them at the end of the text.
      if (last.number < text.lines) {
        return { from: first.from, to: text.line(last.number + 1).from };
      }
      if (first.number > 1) {
        return { from: text.line(first.number - 1).to, to: last.to };
      }
      return { from: first.from, to: last.to };
    }
    default: {
      const exhaustive: never = revert;
      return exhaustive;
    }
  }
}

// Escape closes an open panel before anything else hears it (search, autocomplete keep theirs when none is open).
const closeKey = Prec.high(
  keymap.of([
    {
      key: 'Escape',
      run: (view) => {
        if (view.state.field(markersField).open === undefined) {
          return false;
        }
        view.dispatch({ effects: openSet.of(undefined) });
        return true;
      },
    },
  ]),
);
