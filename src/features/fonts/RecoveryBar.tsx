// A font change a crash left half written (the recovery journal found it): one line, with "Undo the unfinished
// change" to put every file back and "Keep as it is" to forget it. The files it touched are in the tip.
import { useState } from 'react';
import type { FontsChanged, FontsResult, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { WarningTriangleIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';

export function RecoveryBar({
  host,
  state,
  run,
}: {
  readonly host: FontsHost;
  readonly state: FontsState;
  readonly run: (send: (state: FontsState) => Promise<FontsResult<FontsChanged>>) => Promise<boolean>;
}) {
  const translate = useTranslate();
  const [busy, setBusy] = useState(false);
  const files = state.unfinished;
  if (files === undefined || files.length === 0) {
    return undefined;
  }
  const answer = async (action: 'undo' | 'keep'): Promise<void> => {
    setBusy(true);
    await run(() => host.recover({ action }));
    setBusy(false);
  };
  return (
    <div className="fonts-finding" data-recovery="">
      <WarningTriangleIcon size={13} />
      <TipAnchor text={translate('fonts.recovery.help', { files: files.join(', ') })} className="fonts-finding-label">
        {translate('fonts.recovery.title')}
      </TipAnchor>
      <button type="button" className="seo-button" disabled={busy} onClick={() => void answer('undo')}>
        {translate('fonts.recovery.undo')}
      </button>
      <button type="button" className="seo-button" disabled={busy} onClick={() => void answer('keep')}>
        {translate('fonts.recovery.keep')}
      </button>
    </div>
  );
}
