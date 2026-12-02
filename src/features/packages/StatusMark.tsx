// Small things that explain themselves on a resting pointer, with no (i) mark beside them (owner, 2026-12-02).
// HoverTip draws the app's own `.rail-tooltip` (as InfoHint does: on the body, or in the open dialog) and adds
// nothing to the accessibility tree, because what it wraps already carries the words: a StatusMark's words are its
// accessible name (so a screen reader reads them as part of the row's button, and colour is never the only signal);
// a row's purpose is its button's description.
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../../shared/core/assert';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../../ui/delayedTooltip';
import FittedTooltip from '../../ui/FittedTooltip';
import '../../ui/infoHint.css';

export type MarkTone = 'danger' | 'warn' | 'update' | 'quiet' | 'calm';

export function HoverTip({
  title,
  help,
  className,
  children,
}: {
  /** The tip's first line; undefined draws no tip at all (the wrapper stays, so nothing remounts). */
  readonly title: string | undefined;
  readonly help?: string | undefined;
  readonly className: string;
  readonly children: ReactNode;
}) {
  assert(title === undefined || title.length > 0, 'HoverTip: a tip says something');
  const tip = useDelayedPlacement(measure);
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <span
      ref={anchor}
      className={className}
      onMouseEnter={(event) => {
        if (title !== undefined) {
          tip.show(event.currentTarget);
        }
      }}
      onMouseLeave={tip.hide}
    >
      {children}
      {title !== undefined &&
        tip.value !== undefined &&
        createPortal(
          <FittedTooltip className="settings-info-tip" role="tooltip" hidden anchor={tip.value}>
            <span className="packages-tip-title">{title}</span>
            {help !== undefined && <span className="packages-tip-help">{help}</span>}
          </FittedTooltip>,
          tooltipHost(anchor.current ?? undefined),
        )}
    </span>
  );
}

export function StatusMark({
  label,
  help,
  tone,
  children,
}: {
  /** What the mark says, in a few words: its accessible name and the tip's first line. */
  readonly label: string;
  /** Why, or what to do: the tip's second line. */
  readonly help: string | undefined;
  readonly tone: MarkTone;
  readonly children: ReactNode;
}) {
  assert(label.length > 0, 'StatusMark: a mark says what it is');
  return (
    <HoverTip title={label} help={help} className="packages-mark-wrap">
      <span className="packages-mark" data-tone={tone} role="img" aria-label={label}>
        {children}
      </span>
    </HoverTip>
  );
}

function measure(element: HTMLElement): TooltipAnchor {
  return tooltipAnchor((element.firstElementChild ?? element).getBoundingClientRect());
}
