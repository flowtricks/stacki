// The table's tooltips: one custom tip for the whole view, never the browser's own `title` (which draws the system's
// box, off-theme, after its own long wait). Two things show it: a control that names itself with `data-tip` (the view
// bar's buttons, the open-item arrow, a column's edge), and text the table cut short with an ellipsis (a cell, a
// column's name), which shows its full words. Why one listener on the view and not a tip per cell: a 5,000-row
// table would mount thousands of tip hooks; delegation costs one, whatever is drawn.
import { useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../../../shared/core/assert';
import FittedTooltip from '../../../ui/FittedTooltip';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../../../ui/delayedTooltip';

/** Text a cell or a header can cut short; its full words are its tip. */
const CUT_TEXT = '.cms-table-text, .cms-table-name, .cms-table-heading-label, .cms-table-chip, .cms-grid-view-current';

interface ShownTip {
  readonly anchor: TooltipAnchor;
  readonly text: string;
  readonly host: HTMLElement;
}

export interface TableTips {
  readonly onPointerOver: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerOut: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  readonly hide: () => void;
  readonly tip: ReactNode;
}

export function useTableTips(): TableTips {
  const place = useCallback((element: HTMLElement): ShownTip | undefined => {
    const text = tipText(element);
    return text === undefined ? undefined : { anchor: tooltipAnchor(element.getBoundingClientRect()), text, host: tooltipHost(element) };
  }, []);
  const tips = useDelayedPlacement(place);
  const { show, showNow, hide } = tips;
  const onPointerOver = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const target = tipTarget(event.target ?? undefined);
      if (target === undefined || event.pointerType === 'touch') {
        return;
      }
      show(target);
    },
    [show],
  );
  const onPointerOut = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const target = tipTarget(event.target ?? undefined);
      // Moving inside the same target (onto its icon or its label) keeps the tip.
      if (target !== undefined && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) {
        return;
      }
      hide();
    },
    [hide],
  );
  const onFocus = useCallback(
    (event: React.FocusEvent<HTMLElement>) => {
      // Keyboard focus shows a named control's tip at once; a cut cell is read through the grid's own label.
      if (event.target instanceof HTMLElement && event.target.matches(':focus-visible') && event.target.dataset['tip'] !== undefined) {
        showNow(event.target);
      }
    },
    [showNow],
  );
  const shown = tips.value;
  const tip =
    shown === undefined
      ? undefined
      : createPortal(
          <FittedTooltip anchor={shown.anchor} preferred="below" className="cms-table-tip" role="tooltip">
            {shown.text}
          </FittedTooltip>,
          shown.host,
        );
  return { onPointerOver, onPointerOut, onFocus, hide, tip };
}

/** The element a pointer at `target` asks a tip of: a named control, or text that is cut short. */
export function tipTarget(target: EventTarget | undefined): HTMLElement | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }
  const named = target.closest<HTMLElement>('[data-tip]');
  if (named !== null) {
    return named;
  }
  const text = target.closest<HTMLElement>(CUT_TEXT);
  return text !== null && isCut(text) ? text : undefined;
}

/** A tip's words: a control's own, or the full words of text drawn cut short. */
export function tipText(element: HTMLElement): string | undefined {
  const named = element.dataset['tip'];
  if (named !== undefined) {
    return named.trim() === '' ? undefined : named;
  }
  if (!isCut(element)) {
    return undefined;
  }
  // A formatted cell's preview names its plain words (an image's alt, no line-break mark); other text is its own.
  const rich = element.querySelector<HTMLElement>('.rich-preview[aria-label]');
  const source = rich === null ? (element.textContent ?? '') : (rich.getAttribute('aria-label') ?? '');
  const words = source.replace(/\s+/g, ' ').trim();
  assert(words.length <= source.length, 'tipText: the tip never adds words');
  return words === '' ? undefined : words;
}

/** Drawn narrower (an ellipsis) or shorter (a clamped tall row) than its words. */
export function isCut(element: HTMLElement): boolean {
  return element.scrollWidth > element.clientWidth + 0.5 || element.scrollHeight > element.clientHeight + 0.5;
}
