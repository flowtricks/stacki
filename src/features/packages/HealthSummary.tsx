// The one status pill at the top of the Packages screen: "All good", "Nothing needs attention", or counts such as
// "1 security issue · 2 updates". Its tone and icon say the same as its words, so colour is never the only signal.
// Clicking it opens the health detail (HealthDetail.tsx) as a popover: the detail never pushes the list down.
import { useId, useRef, useState } from 'react';
import { healthSummary, type HealthChecks, type HealthSummary as Summary } from '../../../shared/properties/packages/healthChecks';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  arrowUp as centralArrowUp,
  checkCircle as centralCheckCircle,
  chevronDown as centralChevronDown,
  warning as centralWarning,
} from '../../ui/central/centralGeometry';
import Popup from '../../ui/Popup';
import { anchoredBox } from './anchoredBox';
import { HealthDetail, type HealthActions } from './HealthDetail';
import { HoverTip } from './StatusMark';

/** The detail's width, and the height it usually needs (it scrolls inside itself when the window is shorter). */
const POPOVER_WIDTH_PX = 340;
const POPOVER_HEIGHT_PX = 420;

const CalmIcon = centralIcon(centralCheckCircle, 12);
const ProblemIcon = centralIcon(centralWarning, 12);
const UpdateIcon = centralIcon(centralArrowUp, 12);
const MoreIcon = centralIcon(centralChevronDown, 12);

/** The breakdown, every count named ("1 security issue · 2 problems · 3 updates"): the pill's tooltip and description. */
export function summaryBreakdown(translate: Translator, summary: Summary): string | undefined {
  const parts: string[] = [];
  if (summary.security > 0) {
    parts.push(translate('packages.summary.security', { count: summary.security }));
  }
  if (summary.problems > 0) {
    parts.push(translate('packages.summary.problems', { count: summary.problems }));
  }
  if (summary.updates > 0) {
    parts.push(translate('packages.summary.updates', { count: summary.updates }));
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * The pill's own words, short enough for the narrowest panel: one count of everything to look at, or of updates
 * alone when nothing else is found; the calm words otherwise. The breakdown is the tooltip and the detail.
 */
export function summaryText(translate: Translator, summary: Summary): string {
  const serious = summary.security + summary.problems;
  if (serious > 0) {
    return translate('packages.summary.toLookAt', { count: serious + summary.updates });
  }
  if (summary.updates > 0) {
    return translate('packages.summary.updates', { count: summary.updates });
  }
  return translate(summary.allChecked ? 'packages.summary.allGood' : 'packages.health.nothingFound');
}

export function HealthSummary({
  checks,
  checking,
  actions,
  made,
}: {
  readonly checks: HealthChecks;
  readonly checking: boolean;
  /** `checkAll` runs every check the person allowed again; undefined when none is allowed yet. */
  readonly actions: HealthActions & { readonly checkAll: (() => void) | undefined };
  readonly made: string;
}) {
  const translate = useTranslate();
  const [anchor, setAnchor] = useState<HTMLElement | undefined>(undefined);
  const summary = healthSummary(checks);
  const text = summaryText(translate, summary);
  const breakdown = summaryBreakdown(translate, summary);
  const breakdownId = useId();
  const close = (): void => setAnchor(undefined);
  const closing = (run: () => void) => (): void => {
    close();
    run();
  };
  // A check started from the detail may first ask (the one-time notice, a dialog of its own, which closes this
  // popover); once the check has its answer the detail opens again on the pill, so the person sees the result.
  const pill = useRef<HTMLButtonElement>(null);
  const reopening = (run: () => Promise<void>) => async (): Promise<void> => {
    await run();
    const button = pill.current;
    if (button !== null && button.isConnected) {
      setAnchor(button);
    }
  };
  return (
    <>
      <HoverTip title={breakdown} className="packages-pill-wrap">
        <button
          ref={pill}
          aria-describedby={breakdown === undefined ? undefined : breakdownId}
          type="button"
          className="packages-pill"
          data-tone={summary.tone}
          aria-haspopup="dialog"
          aria-expanded={anchor !== undefined}
          onClick={(event) => setAnchor(anchor === undefined ? event.currentTarget : undefined)}
        >
          {summary.tone === 'problem' ? <ProblemIcon size={12} /> : summary.tone === 'update' ? <UpdateIcon size={12} /> : <CalmIcon size={12} />}
          <span className="packages-pill-text">{text}</span>
          <MoreIcon size={12} className="packages-pill-more" />
        </button>
      </HoverTip>
      {breakdown !== undefined && (
        <span id={breakdownId} className="packages-described">
          {breakdown}
        </span>
      )}
      {anchor !== undefined && (
        <Popup
          mode="popover"
          anchor={anchor}
          className="packages-health-popover"
          style={anchoredBox(anchor, POPOVER_WIDTH_PX, POPOVER_HEIGHT_PX)}
          role="dialog"
          label={translate('packages.health.title')}
          onClose={close}
        >
          <HealthDetail
            checks={checks}
            checking={checking}
            made={made}
            actions={{
              ...actions,
              checkUpdates: reopening(actions.checkUpdates),
              turnOnSecurity: reopening(actions.turnOnSecurity),
              updateAstro: actions.updateAstro === undefined ? undefined : (version) => closing(() => actions.updateAstro?.(version))(),
              reveal: closing(actions.reveal),
            }}
            footer={
              actions.checkAll !== undefined && (
                <div className="packages-health-foot">
                  <button type="button" className="site-link" disabled={checking} onClick={actions.checkAll}>
                    {translate('packages.health.checkAgain')}
                  </button>
                </div>
              )
            }
          />
        </Popup>
      )}
    </>
  );
}
