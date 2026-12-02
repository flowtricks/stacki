// One field of the agent form (AgentForm.tsx): its label, and the control beneath. A field that needs explaining keeps
// the explanation in one tooltip on the label's own text, never an (i) beside it and never a paragraph: the tip shows
// after the pointer rests on the label, and at once when the keyboard moves into the field (not on a click, which
// would cover the control being typed in). The text is also the control's description, for a screen reader.
import { useId, useRef, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../../shared/core/assert';
import FittedTooltip from '../../ui/FittedTooltip';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from '../../ui/delayedTooltip';

export function AgentFormField(props: {
  /** The control's id, which the label names. */
  readonly id: string;
  readonly label: string;
  /** The explanation, in the label's tooltip. */
  readonly tip?: string | undefined;
  /** A mark after the label: the provider a field is for. */
  readonly mark?: ReactNode;
  /** The field was refused: its control takes the error look (a fill, not a border). */
  readonly invalid: boolean;
  /** The control, given the id of the explanation to describe itself by. */
  readonly children: (describedBy: string | undefined) => ReactNode;
}) {
  assert(props.label.length > 0, 'AgentFormField: a field has a label');
  const labelTip = useLabelTip(props.tip);
  return (
    <div className="agents-field" data-invalid={props.invalid ? '' : undefined} {...labelTip.fieldHandlers}>
      <span className="agents-field-label">
        <label ref={labelTip.labelRef} htmlFor={props.id} {...labelTip.labelProps}>
          {props.label}
        </label>
        {props.mark}
      </span>
      {props.children(labelTip.describedBy)}
      {labelTip.layer}
    </div>
  );
}

/** A heading over a group of fields, with its explanation as a tooltip on its text, as a field's label has. */
export function AgentFormHeading(props: { readonly id: string; readonly label: string; readonly tip: string }) {
  const labelTip = useLabelTip(props.tip);
  return (
    <span className="agents-field-label">
      <span id={props.id} ref={labelTip.labelRef} className="agents-heading" tabIndex={0} {...labelTip.labelProps} {...labelTip.fieldHandlers}>
        {props.label}
      </span>
      {labelTip.layer}
    </span>
  );
}

// The tooltip of a label: hover on the label, keyboard focus arriving in the field, hidden on typing and on leaving.
function useLabelTip(text: string | undefined) {
  assert(text === undefined || text.length > 0, 'useLabelTip: an explanation is not empty');
  const tipId = useId();
  const tip = useDelayedPlacement(measureLabel);
  const labelRef = useRef<HTMLElement & HTMLLabelElement>(null);
  const pointer = useRef(false);
  const inside = (event: FocusEvent<HTMLElement>): boolean => event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
  if (text === undefined) {
    return { labelRef, labelProps: {}, fieldHandlers: {}, describedBy: undefined, layer: undefined };
  }
  return {
    labelRef,
    labelProps: {
      className: 'agents-field-tip',
      onMouseEnter: (event: MouseEvent<HTMLElement>) => tip.show(event.currentTarget),
      onMouseLeave: tip.hide,
    },
    fieldHandlers: {
      onPointerDown: () => {
        pointer.current = true;
      },
      onFocus: (event: FocusEvent<HTMLElement>) => {
        const fromPointer = pointer.current;
        pointer.current = false;
        // Focus moving between parts of one field (a chip's remove, the box) is not arriving at the field.
        if (fromPointer || inside(event) || labelRef.current === null) {
          return;
        }
        tip.showNow(labelRef.current);
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!inside(event)) {
          tip.hide();
        }
      },
      onInput: tip.hide,
    },
    describedBy: tipId,
    layer: (
      <>
        <span id={tipId} className="info-hint-text">
          {text}
        </span>
        {tip.value !== undefined &&
          createPortal(
            <FittedTooltip className="settings-info-tip" preferred="above" role="tooltip" hidden anchor={tip.value}>
              {text}
            </FittedTooltip>,
            tooltipHost(labelRef.current ?? undefined),
          )}
      </>
    ),
  };
}

function measureLabel(element: HTMLElement): TooltipAnchor {
  return tooltipAnchor(element.getBoundingClientRect());
}
