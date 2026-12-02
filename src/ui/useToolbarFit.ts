// How many rich text tools fit on the toolbar's one row, measured from the row itself and measured again whenever its
// width changes (a panel dragged wider, a dialog opened narrow). The widths come from the drawn buttons rather than
// constants, so the CSS stays the one place that sizes them.
//
// Measured in a layout effect, before the browser paints: the first frame already has the fitted row, so nothing wraps
// and then jumps. A row with no width (a hidden tab, or a DOM with no layout) is unmeasured and keeps every tool on the
// row; the next resize corrects it the moment it is drawn.
import { useCallback, useLayoutEffect, useRef, useState, type RefCallback, type RefObject } from 'react';
import { assert } from '../../shared/core/assert';
import { fitCount } from './richToolbarModel';

export interface ToolbarFit {
  readonly row: RefObject<HTMLFieldSetElement>;
  /** The More button, which is drawn (out of the flow when idle) so a tool's width can be read from it. */
  readonly more: RefCallback<HTMLButtonElement>;
  /** Tools kept on the row; undefined until the row has been measured. */
  readonly count: number | undefined;
}

export function useToolbarFit(toolCount: number): ToolbarFit {
  assert(Number.isSafeInteger(toolCount), 'useToolbarFit: a whole number of tools');
  assert(toolCount > 0, 'useToolbarFit: the toolbar has tools');
  const row = useRef<HTMLFieldSetElement>(null);
  const more = useRef<HTMLButtonElement | undefined>(undefined);
  const attachMore = useCallback<RefCallback<HTMLButtonElement>>((element) => {
    more.current = element ?? undefined;
  }, []);
  const [count, setCount] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const element = row.current;
    if (element === null) {
      return undefined;
    }
    const measure = (): void => setCount(measureRow(element, more.current, toolCount));
    measure();
    if (typeof ResizeObserver !== 'function') {
      return undefined;
    }
    // The row's width is the toolbar's, never its content's (richText.css), so a new count cannot resize what is observed.
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [toolCount]);
  return { row, more: attachMore, count };
}

function measureRow(row: HTMLFieldSetElement, more: HTMLButtonElement | undefined, toolCount: number): number | undefined {
  const widthPx = row.clientWidth;
  const toolPx = more?.getBoundingClientRect().width ?? 0;
  if (widthPx > 0) {
    if (toolPx > 0) {
      const gapPx = Number.parseFloat(getComputedStyle(row).columnGap);
      const blockStyle = row.querySelector('.html-block-style');
      const usedPx = blockStyle === null ? 0 : blockStyle.getBoundingClientRect().width;
      return fitCount({ toolCount, toolPx, gapPx: Number.isFinite(gapPx) ? gapPx : 0, roomPx: widthPx - usedPx });
    }
    return undefined;
  }
  return undefined;
}
