// One explanation for a label, as a tip instead of an info mark beside it. Why: a settings list with an "i" after
// every heading and every row reads as noise, while the label itself is the natural place to ask "what is this?".
// The tip waits for a resting pointer on the label, appears at once when the keyboard brings focus into the label's
// row (never on a click, so opening a menu does not also pop a tip), and is linked by aria-describedby, so a screen
// reader hears it with the row. It is the app's one dark tip (`.rail-tooltip` through FittedTooltip).
import { useId, useRef, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../../shared/core/assert';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../delayedTooltip';
import FittedTooltip from '../FittedTooltip';
import '../infoHint.css';

export interface HelpTip {
  /** The element the tip names (the label); undefined text leaves it without one. */
  readonly anchorRef: RefObject<HTMLSpanElement>;
  /** The id of the hidden description, for aria-describedby; undefined when there is nothing to explain. */
  readonly describedBy: string | undefined;
  /** For the label: a resting pointer shows the tip, leaving hides it. */
  readonly labelHandlers: { readonly onMouseEnter: () => void; readonly onMouseLeave: () => void };
  /** For the row around the label and its control: keyboard focus shows the tip, a press or leaving hides it. */
  readonly rowHandlers: {
    readonly onFocus: (event: FocusEvent<HTMLElement>) => void;
    readonly onBlur: (event: FocusEvent<HTMLElement>) => void;
    readonly onPointerDown: () => void;
    readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
  /** The hidden description and, while shown, the tip itself. */
  readonly node: ReactNode;
}

function measureAnchor(element: HTMLElement): TooltipAnchor {
  return tooltipAnchor(element.getBoundingClientRect());
}

export function useHelpTip(text: string | undefined): HelpTip {
  assert(text === undefined || text.length > 0, 'useHelpTip: the explanation is not empty');
  const descriptionId = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tip = useDelayedPlacement(measureAnchor);
  // A pointer waits for the tip; keyboard focus shows it at once.
  const showFor = (timing: 'wait' | 'now'): void => {
    const anchor = anchorRef.current;
    if (text === undefined || anchor === null) {
      return;
    }
    if (timing === 'now') {
      tip.showNow(anchor);
    } else {
      tip.show(anchor);
    }
  };
  return {
    anchorRef,
    describedBy: text === undefined ? undefined : descriptionId,
    labelHandlers: { onMouseEnter: () => showFor('wait'), onMouseLeave: tip.hide },
    rowHandlers: {
      onFocus: (event) => {
        // Only focus inside the row's own markup (not a menu drawn elsewhere that React bubbles here), and only
        // focus the keyboard brought: a click already shows what the person is after.
        const target = event.target;
        if (event.currentTarget.contains(target) && target.matches(':focus-visible')) {
          showFor('now');
        }
      },
      onBlur: (event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          tip.hide();
        }
      },
      onPointerDown: tip.hide,
      onKeyDown: (event) => {
        // Escape closes the tip first; a second Escape reaches whatever holds the list.
        if (event.key === 'Escape' && tip.value !== undefined) {
          event.stopPropagation();
          tip.hide();
        }
      },
    },
    node:
      text === undefined ? undefined : (
        <>
          <span id={descriptionId} className="info-hint-text">
            {text}
          </span>
          {tip.value !== undefined &&
            createPortal(
              <FittedTooltip className="settings-info-tip" role="tooltip" hidden anchor={tip.value}>
                {text}
              </FittedTooltip>,
              tooltipHost(anchorRef.current ?? undefined),
            )}
        </>
      ),
  };
}
