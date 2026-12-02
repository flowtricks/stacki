// The end of a field's label row (fieldIssue.ts): a small warning mark while the field's value has an issue, its words
// as the tooltip, and the same words, hidden, for the field's controls to be described by. The mark is the danger
// colour on the panel; a soft danger fill shows only on the mark itself while it is pointed at, never on the field.
import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../shared/core/assert';
import FittedTooltip from './FittedTooltip';
import { tooltipHost, useDelayedTooltip } from './delayedTooltip';
import { markFieldControls, type FieldMarks } from './fieldIssue';
import { WarningTriangleIcon } from './Icons';
import './fieldIssue.css';

export function FieldIssueMark({ marks }: { readonly marks: FieldMarks }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const descriptionId = useId();
  const tip = useDelayedTooltip();
  const { issue } = marks;
  // After every render: a field's controls can be replaced (a `{}` toggled, a dropdown opened) without this row changing.
  useLayoutEffect(() => {
    const node = anchor.current;
    assert(node !== null, 'FieldIssueMark: the anchor is mounted');
    const field = node.closest('.props-field');
    if (field === null) {
      return undefined;
    }
    return markFieldControls(field, marks, descriptionId);
  });
  return (
    <span ref={anchor} className="field-issue-anchor">
      {issue !== undefined && (
        <>
          {/* Read by assistive technology through aria-describedby; never drawn, so nothing is appended under the field. */}
          <span id={descriptionId} hidden>
            {issue.message}
          </span>
          <span className="field-issue-mark" aria-hidden="true" data-tip={issue.message} onMouseEnter={tip.show} onMouseLeave={tip.hide}>
            <WarningTriangleIcon size={12} />
          </span>
          {tip.value !== undefined &&
            createPortal(
              <FittedTooltip anchor={tip.value} role="tooltip">
                {issue.message}
              </FittedTooltip>,
              tooltipHost(anchor.current ?? undefined),
            )}
        </>
      )}
    </span>
  );
}
