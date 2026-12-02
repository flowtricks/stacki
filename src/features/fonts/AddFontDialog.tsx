// "Add a font": a larger window over the app, in two steps. First the font: uploaded files (dropped or chosen,
// each checked by the host before anything else happens) or an online provider's family, with the options
// that decide how it loads. Then every change it makes, shown as the files and code it adds, before one
// button makes them all. Nothing enters the project until then, and one undo reverses it.
import { useState } from 'react';
import type { FontPlan, FontsChanged, FontsResult, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import Popup from '../../ui/Popup';
import SegmentedControl from '../../ui/SegmentedControl';
import { draftProblem, initialDraft, requestOf, type AddDraft, type AddSource } from './addFontModel';
import { DRAFT_KEYS, FONT_ERROR_KEYS } from './fontsText';
import { OnlineFields } from './OnlineFields';
import { PlanReview } from './PlanReview';
import { SetupFields } from './SetupFields';
import { UploadFaces } from './UploadFaces';

export interface AddFontStart {
  /** A variable a page already asks for (a "Set it up" fix). */
  readonly cssVariable: string | undefined;
  /** `exists`: a page already has the `<Font>` tag (a FontFamilyNotFound fix), so no tag is added again. */
  readonly tag: 'add' | 'exists';
}

type Step = { readonly kind: 'font' } | { readonly kind: 'review'; readonly plan: FontPlan } | { readonly kind: 'writing'; readonly plan: FontPlan };

export function AddFontDialog({
  host,
  state,
  start,
  onClose,
  onAdded,
  run,
}: {
  readonly host: FontsHost;
  readonly state: FontsState;
  readonly start: AddFontStart;
  readonly onClose: () => void;
  readonly onAdded: (family: string) => void;
  readonly run: (send: (state: FontsState) => Promise<FontsResult<FontsChanged>>) => Promise<boolean>;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState<AddDraft>(() => initialDraft(state, start));
  const [step, setStep] = useState<Step>({ kind: 'font' });
  const [checking, setChecking] = useState(false);
  const problem = draftProblem(draft, state);
  const update = (change: (current: AddDraft) => AddDraft): void => setDraft(change);

  const review = async (): Promise<void> => {
    const request = requestOf(draft, state);
    if (request === undefined) {
      return;
    }
    setChecking(true);
    try {
      const planned = await host.preview(request);
      if (planned.ok) {
        setStep({ kind: 'review', plan: planned.value });
      } else {
        reportErrorToast(translate(FONT_ERROR_KEYS[planned.error.code]));
      }
    } catch (failure: unknown) {
      console.warn('Previewing a font setup failed.', failure);
      reportErrorToast(translate('fonts.error.filesystem'));
    } finally {
      setChecking(false);
    }
  };

  const confirm = async (close: () => void): Promise<void> => {
    if (step.kind !== 'review') {
      return;
    }
    setStep({ kind: 'writing', plan: step.plan });
    const written = await run((current) => {
      const request = requestOf(draft, current);
      return request === undefined ? Promise.resolve({ ok: false, error: { code: 'invalid' } }) : host.setUp(request);
    });
    if (written) {
      onAdded(draft.family);
      close();
    } else {
      setStep({ kind: 'font' });
    }
  };

  const sources = [
    { value: 'upload' as const, label: translate('fonts.addDialog.upload') },
    { value: 'online' as const, label: translate('fonts.addDialog.online') },
  ];
  return (
    <Popup className="modal fonts-dialog" role="dialog" label={translate('fonts.addDialog.title')} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{translate(step.kind === 'font' ? 'fonts.addDialog.title' : 'fonts.addDialog.reviewTitle')}</div>
          <div className="modal-body fonts-dialog-body">
            {step.kind === 'font' ? (
              <>
                <SegmentedControl<AddSource>
                  options={sources}
                  value={draft.source}
                  onChange={(source) => update((current) => ({ ...current, source }))}
                  ariaLabel={translate('fonts.addDialog.source')}
                />
                {draft.source === 'upload' ? <UploadFaces host={host} draft={draft} update={update} /> : <OnlineFields draft={draft} update={update} />}
                <SetupFields state={state} draft={draft} update={update} />
              </>
            ) : (
              <PlanReview plan={step.plan} />
            )}
          </div>
          <div className="modal-footer">
            {step.kind === 'font' ? (
              <>
                <button type="button" onClick={close}>
                  {translate('fonts.cancel')}
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={problem !== undefined || checking}
                  title={problem === undefined ? undefined : translate(DRAFT_KEYS[problem])}
                  onClick={() => void review()}
                >
                  {translate('fonts.addDialog.review')}
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={step.kind === 'writing'} onClick={() => setStep({ kind: 'font' })}>
                  {translate('fonts.back')}
                </button>
                <button type="button" className="primary" disabled={step.kind === 'writing'} onClick={() => void confirm(close)}>
                  {translate('fonts.addDialog.confirm')}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Popup>
  );
}
