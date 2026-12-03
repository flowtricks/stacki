// Sideways scrolling that never leaves a column half under the pinned ones. The scroller snaps (cmsTable.css,
// `scroll-snap-type: x mandatory`) so a column's start meets the pinned columns' end whenever scrolling stops; this
// hook gives the snap its numbers. Why snap at all: a column cut mid-letter at the pinned edge read as a clipping bug
// ("agline", "ge-green cottage") however correct the scroll offset was.
//
// Two numbers make every resting place a clean one:
// - `--cms-table-snap-start`, the pinned columns' width, is the scroll padding, so "a column's start" means the
//   pinned edge, not the scroller's own edge (where the column would sit hidden under the pinned ones);
// - `--cms-table-end-pad`, at most one column's width of room after the last column, so the farthest scroll is itself
//   a column start. Without it the farthest place is wherever the content ends, which cuts a column again.
//
// It also marks the frame around the scroller: `data-scrolled` while columns pass under the pinned ones (the pinned
// edge's shadow shows only then), `data-more` while columns lie past the end edge (a shade says so).
import { useLayoutEffect, type RefObject } from 'react';
import { assert } from '../../../../shared/core/assert';

export interface ColumnMeasure {
  /** The box column and the pinned columns: where scrolled columns start to be hidden. */
  readonly pinnedEndPx: number;
  /** The scrolling columns' widths, in order. */
  readonly widthsPx: readonly number[];
  readonly clientWidthPx: number;
  /** The scrollbar's reserved gutter at the end edge (`scrollbar-gutter: stable`). */
  readonly gutterPx: number;
}

/** The scroll offsets a column start meets the pinned edge at, first to last. */
export function snapOffsets(measure: Pick<ColumnMeasure, 'widthsPx'>): readonly number[] {
  const offsets: number[] = [0];
  let start = 0;
  for (const width of measure.widthsPx) {
    assert(width >= 0, 'snapOffsets: a column has no negative width');
    start += width;
    offsets.push(start);
  }
  return offsets;
}

/** The room after the last column that makes the farthest scroll a column start: none when the columns all fit. */
export function endPadPx(measure: ColumnMeasure): number {
  const offsets = snapOffsets(measure);
  const contentPx = measure.pinnedEndPx + (offsets[offsets.length - 1] ?? 0);
  const farthestPx = contentPx - measure.clientWidthPx;
  if (farthestPx <= 0) {
    return 0;
  }
  const landing = offsets.find((offset) => offset >= farthestPx) ?? farthestPx;
  // Chromium takes the farthest snap place as the content's width less the scroller's whole width, gutter included,
  // so the gutter's width is added: without it the farthest rest falls that many pixels short of the last start.
  const pad = landing - farthestPx + measure.gutterPx;
  assert(pad >= 0, 'endPadPx: the room is never negative');
  assert(pad <= Math.max(0, ...measure.widthsPx) + measure.gutterPx, 'endPadPx: the room is at most one column');
  return pad;
}

/**
 * Where to scroll so a column spanning `start`..`end` (content pixels, from the row's start) is whole in view, on a
 * column start; undefined when it already is.
 */
export function revealOffset(measure: ColumnMeasure, scrollPx: number, cell: { readonly start: number; readonly end: number }): number | undefined {
  assert(cell.end >= cell.start, 'revealOffset: a cell ends after it starts');
  const offsets = snapOffsets(measure);
  if (cell.start < scrollPx + measure.pinnedEndPx) {
    // Its start is under the pinned columns: bring that start to their edge.
    return Math.max(0, cell.start - measure.pinnedEndPx);
  }
  if (cell.end > scrollPx + measure.clientWidthPx) {
    // Its end is past the far edge: the least column start that shows it whole.
    const least = cell.end - measure.clientWidthPx;
    return offsets.find((offset) => offset >= least) ?? least;
  }
  return undefined;
}

/** The scroller's columns as the header draws them. */
export function measureColumns(scroller: HTMLElement): ColumnMeasure | undefined {
  const head = scroller.querySelector<HTMLElement>('.cms-table-head');
  if (head === null) {
    return undefined;
  }
  let pinnedEndPx = 0;
  const widthsPx: number[] = [];
  for (const cell of Array.from(head.children)) {
    if (!(cell instanceof HTMLElement) || !cell.matches('.cms-table-lead, .cms-table-cell')) {
      continue;
    }
    if (cell.matches('.cms-table-lead, .cms-table-pinned')) {
      pinnedEndPx += cell.offsetWidth;
    } else {
      widthsPx.push(cell.offsetWidth);
    }
  }
  return { pinnedEndPx, widthsPx, clientWidthPx: scroller.clientWidth, gutterPx: Math.max(0, scroller.offsetWidth - scroller.clientWidth) };
}

/** Where the keyboard's reveal scrolls to for a cell, in this scroller (left to right). */
export function revealLeft(scroller: HTMLElement, cell: { readonly start: number; readonly end: number }): number | undefined {
  const measure = measureColumns(scroller);
  return measure === undefined ? undefined : revealOffset(measure, Math.abs(scroller.scrollLeft), cell);
}

export function useColumnSnap(scroller: RefObject<HTMLElement>, columns: { readonly pinnedPx: number; readonly layoutKey: string }): void {
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null) {
      return undefined;
    }
    const frame = element.parentElement;
    const edges = () => {
      if (frame === null) {
        return;
      }
      const scrolled = Math.abs(element.scrollLeft);
      const room = element.scrollWidth - element.clientWidth - scrolled;
      frame.toggleAttribute('data-scrolled', scrolled > 0.5);
      frame.toggleAttribute('data-more', room > 0.5);
    };
    const measure = () => {
      const columnsNow = measureColumns(element);
      if (columnsNow === undefined) {
        return;
      }
      element.style.setProperty('--cms-table-snap-start', `${columnsNow.pinnedEndPx}px`);
      element.style.setProperty('--cms-table-end-pad', `${endPadPx(columnsNow)}px`);
      edges();
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    observer?.observe(element);
    element.addEventListener('scroll', edges, { passive: true });
    return () => {
      observer?.disconnect();
      element.removeEventListener('scroll', edges);
    };
  }, [scroller, columns.pinnedPx, columns.layoutKey]);
}
