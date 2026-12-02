// "Add a font": a larger window over the app, in two steps. First the font: uploaded files (dropped or chosen,
// each checked by the host before anything else happens) or an online family found by search, drawn in itself,
// with the options that decide how it loads. Then every change it makes, shown as the files and code it adds,
// before one button makes them all. The same window replaces a font (its CSS variable stays, so every style and
// role keeps following it) and adds files to an uploaded font. Nothing enters the project until the last button,
// and one undo reverses it.
import { useState } from 'react';
import type { FontPlan, FontsChanged, FontsResult, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { reportErrorToast } from '../../ui/errorNotices';
import Popup from '../../ui/Popup';
import SegmentedControl from '../../ui/SegmentedControl';
import TipAnchor from '../../ui/TipAnchor';
import { changeRequestOf, draftProblem, initialDraft, requestOf, type AddDraft, type AddSource } from './addFontModel';
import type { AddFontStart } from './fontActions';
import { DRAFT_KEYS, FONT_ERROR_KEYS } from './fontsText';
import { OnlineFields } from './OnlineFields';
import { PlanReview } from './PlanReview';
import { SetupFields } from './SetupFields';
import { UploadFaces } from './UploadFaces';
import type { CatalogAccess } from './useCatalog';

type Step = { readonly kind: 'font' } | { readonly kind: 'review'; readonly plan: FontPlan } | { readonly kind: 'writing'; readonly plan: FontPlan };

function titleOf(translate: ReturnType<typeof useTranslate>, start: AddFontStart): string {
  switch (start.mode.kind) {
    case 'add':
      return translate('fonts.addDialog.title');
    case 'replace':
      return translate('fonts.replace.title', { family: start.mode.family });
    case 'faces':
      return translate('fonts.faces.title', { family: start.mode.family });
    default: {
      const exhaustive: never = start.mode;
      return exhaustive;
    }
  }
}

export function AddFontDialog({
  host,
  state,
  start,
  catalog,
  sampleText,
  onClose,
  onAdded,
  run,
}: {
  readonly host: FontsHost;
  readonly state: FontsState;
  readonly start: AddFontStart;
  readonly catalog: CatalogAccess;
  readonly sampleText: string;
  readonly onClose: () => void;
  readonly onAdded: (family: string) => void;
  readonly run: (send: (state: FontsState) => Promise<FontsResult<FontsChanged>>) => Promise<boolean>;
}) {
  const translate = useTranslate();
  const mode = start.mode;
  const [draft, setDraft] = useState<AddDraft>(() => initialDraft(state, start));
  const [step, setStep] = useState<Step>({ kind: 'font' });
  const [checking, setChecking] = useState(false);
  const problem = draftProblem(draft, state, mode);
  const update = (change: (current: AddDraft) => AddDraft): void => setDraft(change);

  const preview = (current: FontsState): Promise<FontsResult<FontPlan>> | undefined => {
    if (mode.kind === 'add') {
      const request = requestOf(draft, current, mode);
      return request === undefined ? undefined : host.preview(request);
    }
    const request = changeRequestOf(draft, current, mode);
    return request === undefined ? undefined : host.previewChange(request);
  };

  const send = (current: FontsState): Promise<FontsResult<FontsChanged>> => {
    if (mode.kind === 'add') {
      const request = requestOf(draft, current, mode);
      return request === undefined ? Promise.resolve({ ok: false, error: { code: 'invalid' } }) : host.setUp(request);
    }
    const request = changeRequestOf(draft, current, mode);
    return request === undefined ? Promise.resolve({ ok: false, error: { code: 'invalid' } }) : host.change(request);
  };

  const review = async (): Promise<void> => {
    const asked = preview(state);
    if (asked === undefined) {
      return;
    }
    setChecking(true);
    try {
      const planned = await asked;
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
    const written = await run(send);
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
  const title = titleOf(translate, start);
  return (
    <Popup className="modal fonts-dialog" role="dialog" label={title} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{step.kind === 'font' ? title : translate('fonts.addDialog.reviewTitle')}</div>
          <div className="modal-body fonts-dialog-body">
            {step.kind === 'font' ? (
              <>
                {mode.kind !== 'faces' && (
                  <SegmentedControl<AddSource>
                    options={sources}
                    value={draft.source}
                    onChange={(source) => update((current) => ({ ...current, source }))}
                    ariaLabel={translate('fonts.addDialog.source')}
                  />
                )}
                {draft.source === 'upload' ? (
                  <UploadFaces host={host} draft={draft} update={update} files={start.files} />
                ) : (
                  <OnlineFields host={host} draft={draft} update={update} catalog={catalog} sampleText={sampleText} />
                )}
                {mode.kind !== 'faces' && <SetupFields state={state} draft={draft} update={update} mode={mode.kind} />}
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
                <TipAnchor text={problem === undefined ? undefined : translate(DRAFT_KEYS[problem])}>
                  <button type="button" disabled={problem !== undefined || checking} onClick={() => void review()}>
                    {translate('fonts.addDialog.review')}
                  </button>
                </TipAnchor>
              </>
            ) : (
              <>
                <button type="button" disabled={step.kind === 'writing'} onClick={() => setStep({ kind: 'font' })}>
                  {translate('fonts.back')}
                </button>
                <button type="button" className="primary" disabled={step.kind === 'writing'} onClick={() => void confirm(close)}>
                  {translate(mode.kind === 'add' ? 'fonts.addDialog.confirm' : 'fonts.change.confirm')}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Popup>
  );
}
