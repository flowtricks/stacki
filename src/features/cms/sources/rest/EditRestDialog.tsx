// Edit connection for a REST API source: the Add source step again, filled in from the content config (address, key
// placement, list, fields, address field, copy), the key shown only as "Saved in .env" with Replace. Then Review
// changes (the config's new declaration as highlighted code, a replaced key as a masked `.env` line) and Save, one
// undo step. The dialog opens on its first frame with skeleton rows while the connection is read.
import { useEffect, useState } from 'react';
import type { SourcePlan, SourceStart } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import type { RestConnection } from '../../../../../shared/properties/cmsSources/rest/restSourceContract';
import { sourcePlan } from '../../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import { reportActionToast, reportErrorToast } from '../../../../ui/errorNotices';
import Popup from '../../../../ui/Popup';
import { SkeletonRows } from '../../../../ui/Skeleton';
import { refusalText } from '../addSource/AddSourceDialog';
import { ReviewChanges } from '../addSource/ReviewChanges';
import type { ReadyToReview } from '../addSource/sourceSteps';
import { StepCancelContext } from '../addSource/StepFooter';
import { SourceKindIcon } from '../sourceIcons';
import { recordSourceStep, useSourceUndo } from '../sourceUndo';
import { restConnection } from './restBridge';
import { RestSourceStep } from './RestSourceStep';
import '../addSource/addSourceDialog.css';

type Phase =
  | { readonly kind: 'step'; readonly previous: ReadyToReview | undefined }
  | { readonly kind: 'review'; readonly ready: ReadyToReview; readonly plan: Extract<SourcePlan, { kind: 'plan' }> | undefined };

// The step reads only what an Add source dialog's start says about the config; an existing source's site supports it.
const EDIT_START: SourceStart = { support: { kind: 'supported' }, rowOrder: false, config: { kind: 'ready', path: 'src/content.config.ts' }, files: [] };

export function EditRestDialog(props: { readonly projectPath: string; readonly collection: string; readonly onClose: () => void }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const record = useSourceUndo();
  const connection = useConnection(props);
  const [phase, setPhase] = useState<Phase>({ kind: 'step', previous: undefined });
  const [busy, setBusy] = useState(false);
  const review = async (ready: ReadyToReview) => {
    setPhase({ kind: 'review', ready, plan: undefined });
    const plan = await sourcePlan(props.projectPath, ready.request);
    if (!plan.ok) {
      reportErrorToast(translateDescribed(plan));
      setPhase({ kind: 'step', previous: ready });
      return;
    }
    if (plan.value.kind === 'refused') {
      reportErrorToast(refusalText(plan.value, translate));
      setPhase({ kind: 'step', previous: ready });
      return;
    }
    setPhase({ kind: 'review', ready, plan: plan.value });
  };
  const save = async (ready: ReadyToReview, revision: string, close: () => void) => {
    setBusy(true);
    const saved = await ready.add(revision);
    setBusy(false);
    if (!saved.ok) {
      reportErrorToast(translateDescribed(saved));
      return;
    }
    recordSourceStep(record, {
      projectPath: props.projectPath,
      token: saved.value.undo,
      label: 'cmsRest.edit.title',
      translate,
      translateDescribed,
      after: () => undefined,
    });
    reportActionToast(translate('cmsRest.edit.saved'), 'success', []);
    close();
  };
  const title = translate('cmsRest.edit.title');
  return (
    <Popup className="modal add-source-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header add-source-header">
            <SourceKindIcon kind="rest-api" size={14} />
            <h4>{title}</h4>
          </div>
          {connection === undefined ? (
            <div className="modal-body add-source-body" aria-busy="true">
              <SkeletonRows count={5} />
            </div>
          ) : phase.kind === 'step' ? (
            <StepCancelContext.Provider value={close}>
              <RestSourceStep
                projectPath={props.projectPath}
                start={EDIT_START}
                previous={phase.previous}
                editing={{ collection: props.collection, connection }}
                onReady={(ready) => void review(ready)}
              />
            </StepCancelContext.Provider>
          ) : (
            <>
              <div className="modal-body add-source-body">
                <ReviewChanges files={phase.plan?.files} />
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => setPhase({ kind: 'step', previous: phase.ready })}>
                  {translate('cmsSources.dialog.back')}
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={phase.plan === undefined || busy}
                  onClick={() => {
                    if (phase.plan !== undefined) {
                      void save(phase.ready, phase.plan.revision, close);
                    }
                  }}
                >
                  {translate('cmsRest.edit.save')}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Popup>
  );
}

// The source as its config states it, read once per open; a read that fails is a toast and the dialog closes.
function useConnection(props: { readonly projectPath: string; readonly collection: string; readonly onClose: () => void }): RestConnection | undefined {
  const translateDescribed = useTranslateDescribed();
  const [connection, setConnection] = useState<RestConnection | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void restConnection(props.projectPath, props.collection).then((result) => {
      if (!current) {
        return;
      }
      if (result.ok) {
        setConnection(result.value);
      } else {
        reportErrorToast(translateDescribed(result));
        props.onClose();
      }
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read per open dialog
  }, [props.projectPath, props.collection]);
  return connection;
}
