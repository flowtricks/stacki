// Review changes for any change to a font already set up: the host previews it, the dialog shows every file it
// writes and every note, and one primary button makes it all (one undo). Nothing is written before that button.
// A removal can also delete the font's files: a switch, off by default, that previews again when turned on.
import { useEffect, useRef, useState } from 'react';
import type { FontChangeRequest } from '../../../shared/properties/fonts/fontChanges';
import type { FontPlan, FontsChanged, FontsResult, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import Popup from '../../ui/Popup';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { SwitchRow } from '../../ui/Switch';
import { FONT_ERROR_KEYS } from './fontsText';
import { PlanReview } from './PlanReview';

type Step = { readonly kind: 'loading' } | { readonly kind: 'review'; readonly plan: FontPlan } | { readonly kind: 'writing'; readonly plan: FontPlan };

/** A request with its revision taken from whatever description is current when it is sent. */
export type ChangeOf = (state: FontsState, options: { readonly deleteFiles: boolean }) => FontChangeRequest;

export function ChangeDialog({
  host,
  state,
  title,
  changeOf,
  deleteSwitch,
  onClose,
  onDone,
  run,
}: {
  readonly host: FontsHost;
  readonly state: FontsState;
  readonly title: string;
  readonly changeOf: ChangeOf;
  /** Offers "Also delete the font files" when the change can delete some. */
  readonly deleteSwitch: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
  readonly run: (send: (state: FontsState) => Promise<FontsResult<FontsChanged>>) => Promise<boolean>;
}) {
  const translate = useTranslate();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  // The request and the close are read when the preview is asked for; the state and the switch decide when that is.
  const latest = useRef({ changeOf, onClose });
  latest.current = { changeOf, onClose };
  useEffect(() => {
    let live = true;
    const { onClose: leave } = latest.current;
    setStep({ kind: 'loading' });
    host.previewChange(latest.current.changeOf(state, { deleteFiles })).then(
      (planned) => {
        if (!live) {
          return;
        }
        if (planned.ok) {
          setStep({ kind: 'review', plan: planned.value });
        } else {
          reportErrorToast(translate(FONT_ERROR_KEYS[planned.error.code]));
          leave();
        }
      },
      (failure: unknown) => {
        console.warn('Previewing a font change failed.', failure);
        reportErrorToast(translate('fonts.error.filesystem'));
        leave();
      },
    );
    return () => {
      live = false;
    };
  }, [host, state, deleteFiles, translate]);

  const confirm = async (close: () => void): Promise<void> => {
    if (step.kind !== 'review') {
      return;
    }
    setStep({ kind: 'writing', plan: step.plan });
    const written = await run((current) => host.change(changeOf(current, { deleteFiles })));
    if (written) {
      onDone();
    }
    close();
  };

  return (
    <Popup className="modal fonts-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{title}</div>
          <div className="modal-body fonts-dialog-body" data-change-dialog="">
            {deleteSwitch && <SwitchRow label={translate('fonts.change.deleteFiles')} checked={deleteFiles} onToggle={() => setDeleteFiles(!deleteFiles)} />}
            {step.kind === 'loading' ? (
              <div className="fonts-review" aria-busy="true">
                <Skeleton width="60%" height="12px" />
                <SkeletonRows count={3} row={(width) => <Skeleton width={`${width}%`} height="40px" />} />
              </div>
            ) : (
              <PlanReview plan={step.plan} />
            )}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('fonts.cancel')}
            </button>
            <button type="button" className="primary" disabled={step.kind !== 'review'} onClick={() => void confirm(close)}>
              {translate('fonts.change.confirm')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
