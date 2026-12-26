// The change marks along an editor's scrollbar, as VS Code's overview ruler draws them: the whole file's changes since
// the last commit at once, each where the scrollbar's thumb sits when that change is in view. An editor whose text fits
// without scrolling has no scrollbar and draws no marks.
//
// The marks lie over the scrollbar's own lane (files.css), so they take no width from the code. A click on one brings
// its change to the middle of the editor. The thumb is under the mark once its change is in view, so a drag or a wheel
// that starts on a mark scrolls as it does on the bar; everywhere else the pointer goes through to the bar itself.
// Heights come from the editor's height map, not from line numbers, so folded lines and an open change panel count for
// the room they take.
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type PluginValue, type ViewUpdate } from '@codemirror/view';
import { assert } from '../../../shared/core/assert';
import { lineWithin, type FileChange, type FileChangeKind } from './fileChanges';

/** The least height of a mark: a one-line change in a long file is a fraction of a pixel and must still be seen. */
export const OVERVIEW_MARK_HEIGHT_PX_MIN = 3;

/**
 * The most of a change's own height its mark takes. In a file barely longer than the editor the track is almost as tall
 * as the text, and a mark would be as tall as the lines it stands for. VS Code scrolls past the end of the text, which
 * halves the marks of such a file; this gives the same height. A file of two screens or more is not affected.
 */
export const OVERVIEW_MARK_HEIGHT_SHARE_MAX = 0.5;

/** A change's place in the scrolled content. A deletion covers no line, so its top and bottom are the same. */
export interface OverviewSpan {
  readonly kind: FileChangeKind;
  readonly topPx: number;
  readonly bottomPx: number;
}

/** A mark's place on the scrollbar's track. */
export type OverviewMark = OverviewSpan;

/**
 * The marks for `spans`, which come in document order. Marks of one kind that touch are joined, so there are never more
 * marks than the track has pixels to show them, however many changes the file has.
 */
export function overviewMarks(spans: readonly OverviewSpan[], size: { readonly contentPx: number; readonly trackPx: number }): readonly OverviewMark[] {
  const { contentPx, trackPx } = size;
  // Everything is in view: there is no scrollbar to mark.
  if (contentPx <= trackPx) {
    return [];
  }
  const marks: OverviewMark[] = [];
  const lastOfKind = new Map<FileChangeKind, number>();
  for (const span of spans) {
    const mark = markOf(span, contentPx, trackPx);
    const lastIndex = lastOfKind.get(span.kind);
    const last = lastIndex === undefined ? undefined : marks[lastIndex];
    if (lastIndex !== undefined && last !== undefined && mark.topPx <= last.bottomPx) {
      marks[lastIndex] = { ...last, bottomPx: Math.max(last.bottomPx, mark.bottomPx) };
    } else {
      lastOfKind.set(span.kind, marks.length);
      marks.push(mark);
    }
  }
  return marks;
}

function markOf(span: OverviewSpan, contentPx: number, trackPx: number): OverviewMark {
  assert(span.topPx <= span.bottomPx, 'overviewMarks: a span keeps its order');
  const scale = trackPx / contentPx;
  const spanPx = span.bottomPx - span.topPx;
  const shownPx = spanPx * Math.min(scale, OVERVIEW_MARK_HEIGHT_SHARE_MAX);
  // A mark shorter than its change's place on the track sits in the middle of that place.
  const top = Math.floor(span.topPx * scale + (spanPx * scale - shownPx) / 2);
  const heightPx = Math.max(OVERVIEW_MARK_HEIGHT_PX_MIN, Math.round(shownPx));
  // Raised to the least height at the end of the file, a mark would run past the track.
  const topPx = Math.max(0, Math.min(top, trackPx - heightPx));
  return { kind: span.kind, topPx, bottomPx: topPx + heightPx };
}

/**
 * The height in the content to bring to the middle of the editor for a click at `clickedPx`: the middle of the nearest
 * change, or the clicked part of a change taller than the editor. A mark can stand for several joined changes, and one
 * pixel of the track for many lines, so the click alone could land beside the change.
 */
export function overviewTarget(spans: readonly OverviewSpan[], clickedPx: number, viewPx: number): number | undefined {
  let nearest: { readonly span: OverviewSpan; readonly distancePx: number } | undefined;
  for (const span of spans) {
    const distancePx = Math.max(span.topPx - clickedPx, clickedPx - span.bottomPx, 0);
    if (nearest === undefined || distancePx < nearest.distancePx) {
      nearest = { span, distancePx };
    }
  }
  if (nearest === undefined) {
    return undefined;
  }
  const { topPx, bottomPx } = nearest.span;
  if (bottomPx - topPx <= viewPx) {
    return (topPx + bottomPx) / 2;
  }
  return Math.min(Math.max(clickedPx, topPx), bottomPx);
}

/** Draws the marks of the changes `changesOf` reads from the editor's state; it returns the same array until they change. */
export function fileChangeOverview(changesOf: (state: EditorState) => readonly FileChange[] | undefined): Extension {
  return ViewPlugin.define((view) => new ChangeOverview(view, changesOf));
}

/** How far a press on a mark moves before it is a drag of the scrollbar and no longer a click. */
const DRAG_START_PX = 3;

/** A press that began on a mark, until the pointer is released. */
interface MarkPress {
  readonly kind: FileChangeKind;
  readonly startClientY: number;
  readonly startScrollTop: number;
  readonly phase: 'click' | 'drag';
}

class ChangeOverview implements PluginValue {
  private readonly track = document.createElement('div');
  /** The marks as drawn: the track's children, in the same order. */
  private marks: readonly OverviewMark[] = [];
  private press: MarkPress | undefined;

  constructor(
    private readonly view: EditorView,
    private readonly changesOf: (state: EditorState) => readonly FileChange[] | undefined,
  ) {
    this.track.className = 'cm-file-overview';
    this.track.setAttribute('aria-hidden', 'true');
    // The listeners go with the track, which only this plugin holds.
    this.track.addEventListener('mousedown', (event) => event.preventDefault()); // The caret and the focus stay in the code.
    this.track.addEventListener('pointerdown', (event) => this.pressStart(event));
    this.track.addEventListener('pointermove', (event) => this.pressMove(event));
    this.track.addEventListener('pointerup', (event) => this.pressEnd(event));
    this.track.addEventListener('pointercancel', () => {
      this.press = undefined;
    });
    // The track is beside the scroller, not in it, so a wheel over a mark would scroll nothing.
    this.track.addEventListener('wheel', (event) => view.scrollDOM.scrollBy({ top: event.deltaY, left: event.deltaX }), { passive: true });
    view.dom.append(this.track);
  }

  update(update: ViewUpdate): void {
    if (update.geometryChanged || this.changesOf(update.startState) !== this.changesOf(update.state)) {
      this.schedule();
    }
  }

  destroy(): void {
    this.track.remove();
  }

  private pressStart(event: PointerEvent): void {
    const index = [...this.track.children].findIndex((element) => element === event.target);
    const mark = this.marks[index];
    if (mark === undefined || event.button !== 0) {
      return;
    }
    // Held by the track: the marks are drawn again while a drag scrolls, and the pressed one would take the drag with it.
    this.track.setPointerCapture(event.pointerId);
    this.press = { kind: mark.kind, startClientY: event.clientY, startScrollTop: this.view.scrollDOM.scrollTop, phase: 'click' };
  }

  private pressMove(event: PointerEvent): void {
    const { press } = this;
    if (press === undefined) {
      return;
    }
    const movedPx = event.clientY - press.startClientY;
    if (press.phase === 'click' && Math.abs(movedPx) < DRAG_START_PX) {
      return;
    }
    this.press = { ...press, phase: 'drag' };
    const { scrollDOM } = this.view;
    scrollDOM.scrollTop = press.startScrollTop + movedPx * (scrollDOM.scrollHeight / scrollDOM.clientHeight);
  }

  private pressEnd(event: PointerEvent): void {
    const { press, view } = this;
    this.press = undefined;
    if (press === undefined || press.phase === 'drag') {
      return;
    }
    const { scrollDOM } = view;
    const clickedPx = (event.clientY - this.track.getBoundingClientRect().top) * (scrollDOM.scrollHeight / scrollDOM.clientHeight);
    const spans = changeSpans(view, this.changesOf(view.state) ?? []).filter((span) => span.kind === press.kind);
    const targetPx = overviewTarget(spans, clickedPx, scrollDOM.clientHeight);
    if (targetPx !== undefined) {
      const line = view.lineBlockAtHeight(targetPx - view.documentPadding.top);
      view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
    }
  }

  private schedule(): void {
    this.view.requestMeasure({
      // One drawing per frame, however many updates asked for it.
      key: this,
      read: (view) => {
        const { scrollDOM } = view;
        const trackPx = scrollDOM.clientHeight;
        const contentPx = scrollDOM.scrollHeight;
        // Skips the spans' work when there is nothing to mark.
        const spans = contentPx <= trackPx ? [] : changeSpans(view, this.changesOf(view.state) ?? []);
        return { topPx: scrollDOM.offsetTop, trackPx, marks: overviewMarks(spans, { contentPx, trackPx }) };
      },
      write: ({ topPx, trackPx, marks }) => {
        this.track.style.top = `${topPx}px`;
        this.track.style.height = `${trackPx}px`;
        this.marks = marks;
        this.track.replaceChildren(...marks.map(markElement));
      },
    });
  }
}

function changeSpans(view: EditorView, changes: readonly FileChange[]): readonly OverviewSpan[] {
  const text = view.state.doc;
  const paddingTopPx = view.documentPadding.top;
  const blockOf = (line: number) => view.lineBlockAt(text.line(lineWithin(text, line)).from);
  return changes.map((change): OverviewSpan => {
    if (change.kind === 'deleted') {
      // The lines were after the one the deletion follows, or before the first line of the file.
      const edgePx = change.lineFirst === 0 ? 0 : paddingTopPx + blockOf(change.lineFirst).bottom;
      return { kind: change.kind, topPx: edgePx, bottomPx: edgePx };
    }
    return { kind: change.kind, topPx: paddingTopPx + blockOf(change.lineFirst).top, bottomPx: paddingTopPx + blockOf(change.lineLast).bottom };
  });
}

function markElement(mark: OverviewMark): HTMLElement {
  const element = document.createElement('span');
  element.className = `cm-file-overview-mark cm-file-overview-${mark.kind}`;
  element.style.top = `${mark.topPx}px`;
  element.style.height = `${mark.bottomPx - mark.topPx}px`;
  return element;
}
