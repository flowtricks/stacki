// Removing a REST API source: two choices first, both off by default (also delete its key from `.env`, also delete
// the copy saved in the project), then every file the removal changes as highlighted code (a key's line masked),
// then Remove. The API's own data is never touched; the title's tooltip says so. The files are one undo step; a key
// deleted from `.env` is not in it (a secret is never kept for an undo), which the switch's own words make plain.
import { useEffect, useState } from 'react';
import type { SourcePlan } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { sourcePlan } from '../../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../../../ui/errorNotices';
import Popup from '../../../../ui/Popup';
import { SwitchRow } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import { refusalText } from '../addSource/AddSourceDialog';
import { ReviewChanges } from '../addSource/ReviewChanges';
import { recordSourceStep, useSourceUndo } from '../sourceUndo';
import { removeRestSource } from './restBridge';
import '../addSource/addSourceDialog.css';

type Choice = 'keep' | 'delete';

export function RemoveRestSourceDialog(props: { readonly projectPath: string; readonly collection: string; readonly onClose: () => void }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const record = useSourceUndo();
  const [key, setKey] = useState<Choice>('keep');
  const [snapshot, setSnapshot] = useState<Choice>('keep');
  const plan = useRemovePlan(props, { key, snapshot });
  const [busy, setBusy] = useState(false);
  const remove = async (close: () => void) => {
    if (plan === undefined) {
      return;
    }
    setBusy(true);
    const removed = await removeRestSource(props.projectPath, props.collection, plan.revision, { key, snapshot });
    setBusy(false);
    if (!removed.ok) {
      reportErrorToast(translateDescribed(removed));
      return;
    }
    recordSourceStep(record, {
      projectPath: props.projectPath,
      token: removed.value.undo,
      label: 'cmsSources.undo.remove',
      translate,
      translateDescribed,
      after: () => undefined,
    });
    close();
  };
  const title = translate('cmsSources.remove.title', { collection: props.collection });
  return (
    <Popup className="modal add-source-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header add-source-header">
            <TipAnchor text={translate('cmsRest.remove.keeps')}>
              <h4>{title}</h4>
            </TipAnchor>
          </div>
          <div className="modal-body add-source-body rest-step">
            <SwitchRow label={translate('cmsRest.remove.deleteKey')} checked={key === 'delete'} onToggle={() => setKey(key === 'delete' ? 'keep' : 'delete')} />
            <SwitchRow
              label={translate('cmsRest.remove.deleteSnapshot')}
              checked={snapshot === 'delete'}
              onToggle={() => setSnapshot(snapshot === 'delete' ? 'keep' : 'delete')}
            />
            <ReviewChanges files={plan?.files} />
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('ui.cancel')}
            </button>
            <button type="button" className="danger" disabled={plan === undefined || busy} onClick={() => void remove(close)}>
              {translate('cmsSources.remove.confirm')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

// The removal's plan, read again whenever a choice changes; a refusal is a toast and the dialog closes.
function useRemovePlan(
  props: { readonly projectPath: string; readonly collection: string; readonly onClose: () => void },
  choices: { readonly key: Choice; readonly snapshot: Choice },
): Extract<SourcePlan, { kind: 'plan' }> | undefined {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const [plan, setPlan] = useState<Extract<SourcePlan, { kind: 'plan' }> | undefined>(undefined);
  useEffect(() => {
    let current = true;
    setPlan(undefined);
    void sourcePlan(props.projectPath, { kind: 'remove-rest', collection: props.collection, ...choices }).then((result) => {
      if (!current) {
        return;
      }
      if (!result.ok) {
        reportErrorToast(translateDescribed(result));
        props.onClose();
      } else if (result.value.kind === 'refused') {
        reportErrorToast(refusalText(result.value, translate));
        props.onClose();
      } else {
        setPlan(result.value);
      }
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when a choice changes
  }, [props.projectPath, props.collection, choices.key, choices.snapshot]);
  return plan;
}
