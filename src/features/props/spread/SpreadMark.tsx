// The mark beside a prop's name where a spread is involved: the spread as the
// file writes it, in the fill a connected value wears. Its tooltip says what the
// spread does to this prop.

import { createPortal } from 'react-dom';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { useDelayedPlacement, tooltipAnchor, tooltipHost } from '../../../ui/delayedTooltip';
import FittedTooltip from '../../../ui/FittedTooltip';
import type { SpreadMarkText } from './spreadDisplay';
import './spreadMark.css';

const placeUnder = (element: HTMLElement) => tooltipAnchor(element.getBoundingClientRect());

export function SpreadMark({ mark }: { readonly mark: SpreadMarkText }) {
  const translate = useTranslate();
  const tooltip = useDelayedPlacement(placeUnder);
  const tip = translate(mark.tip, { source: mark.source });
  return (
    <>
      <span
        className={`prop-spread ${mark.tone}`}
        role="img"
        tabIndex={0}
        aria-label={tip}
        onMouseEnter={(event) => tooltip.show(event.currentTarget)}
        onMouseLeave={tooltip.hide}
        onFocus={(event) => tooltip.showNow(event.currentTarget)}
        onBlur={tooltip.hide}
        onClick={(event) => event.stopPropagation()}
      >
        {mark.source}
      </span>
      {tooltip.value !== undefined &&
        createPortal(
          <FittedTooltip role="tooltip" anchor={tooltip.value}>
            {tip}
          </FittedTooltip>,
          tooltipHost(undefined),
        )}
    </>
  );
}
