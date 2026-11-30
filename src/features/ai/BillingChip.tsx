// The panel header's reminder that Claude is billed per use. It shows only while the person's own API key is in use, and
// is the one-click way back: pressing it switches to the subscription at once (nothing is asked, because going back
// can only cost less). The longer words are its tooltip, never a line in the panel.
import { createPortal } from 'react-dom';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { tooltipHost, useDelayedTooltip } from '../../ui/delayedTooltip';
import { reportErrorToast } from '../../ui/errorNotices';
import FittedTooltip from '../../ui/FittedTooltip';
import { WarningTriangleIcon } from '../../ui/Icons';
import { billingFailureKey, switchToSubscription, useClaudeBilling } from './claudeBilling';

export function BillingChip() {
  const translate = useTranslate();
  const state = useClaudeBilling();
  const tip = useDelayedTooltip();
  if (state.kind !== 'api-key') {
    return undefined;
  }
  const label = translate('ai.apiBilling.chip');
  const hint = translate('ai.apiBilling.chip.hint');
  return (
    <>
      <button
        type="button"
        className="ai-billing-chip"
        aria-label={`${label}. ${hint}`}
        onMouseEnter={tip.show}
        onMouseLeave={tip.hide}
        onClick={() =>
          void switchToSubscription().then((outcome) => {
            if (outcome.kind === 'refused') {
              reportErrorToast(translate(billingFailureKey(outcome.failure)));
            }
          })
        }
      >
        <WarningTriangleIcon size={12} />
        <span>{label}</span>
      </button>
      {tip.value !== undefined &&
        createPortal(
          <FittedTooltip role="tooltip" anchor={tip.value}>
            {hint}
          </FittedTooltip>,
          tooltipHost(undefined),
        )}
    </>
  );
}
