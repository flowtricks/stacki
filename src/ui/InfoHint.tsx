// A small (i) mark that holds the longer explanation a settings card does not spend screen space on: the card shows
// its title, and anything longer than a few words lives here. The tip is the app's own dark `.rail-tooltip`, not
// the native `title` (the operating system draws that one late and in its own place). It is drawn on the body, as
// the menu's info tip is, so a dialog's scroll area and clip never cut it. Inside a modal dialog it is drawn in that dialog
// (tooltipHost), because a modal is in the top layer and paints over anything outside it, whatever the z-index.
// Hovering waits a moment so a pointer passing by does not flash tips; keyboard focus shows the tip at once.
// The text is also the button's description (a hidden element it points at), so a screen reader reads it without
// hovering, while the button's own name stays the short, translated "More information".
import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { assert } from '../../shared/core/assert';
import { useTranslate } from '../lib/i18n/useTranslate';
import { centralIcon } from './central/CentralIcon';
import { help as centralHelp, info as centralInfo } from './central/centralGeometry';
import { tooltipAnchor, tooltipHost, useDelayedPlacement, type TooltipAnchor } from './delayedTooltip';
import FittedTooltip from './FittedTooltip';
import './infoHint.css';

const InfoIcon = centralIcon(centralInfo, 12);
// The '?' mark: for a setting whose effect needs explaining ("what does this do?"), where the (i) adds detail.
const HelpIcon = centralIcon(centralHelp, 12);

export default function InfoHint({
  text,
  label,
  mark = 'info',
}: {
  readonly text: string;
  /** Which mark: (i) for more detail, '?' for a setting whose effect is not obvious from its label. */
  readonly mark?: 'info' | 'help';
  /** The button's own name, when it says what it explains ("More about Tools"); "More information" by default. */ readonly label?: string | undefined;
}) {
  assert(text.length > 0, 'InfoHint: the explanation is not empty');
  const translate = useTranslate();
  const descriptionId = useId();
  const tip = useDelayedPlacement(measureAnchor);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="settings-info"
        aria-label={label ?? translate('settings.info.label')}
        aria-describedby={descriptionId}
        // An empty title blanks any `title` an ancestor carries: the browser titles every descendant of a titled element, and its
        // native box would draw over this tip at the same moment. The name and description stay on the aria attributes.
        title=""
        onMouseEnter={(event) => tip.show(event.currentTarget)}
        onMouseLeave={tip.hide}
        onFocus={(event) => tip.showNow(event.currentTarget)}
        onBlur={tip.hide}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          // Escape closes the tip first; a second Escape reaches the dialog.
          if (event.key === 'Escape' && tip.value !== undefined) {
            event.stopPropagation();
            tip.hide();
          }
        }}
      >
        {mark === 'help' ? <HelpIcon /> : <InfoIcon />}
      </button>
      <span id={descriptionId} className="info-hint-text">
        {text}
      </span>
      {tip.value !== undefined &&
        createPortal(
          <FittedTooltip className="settings-info-tip" role="tooltip" hidden anchor={tip.value}>
            {text}
          </FittedTooltip>,
          tooltipHost(button.current ?? undefined),
        )}
    </>
  );
}

function measureAnchor(element: HTMLElement): TooltipAnchor {
  return tooltipAnchor(element.getBoundingClientRect());
}
