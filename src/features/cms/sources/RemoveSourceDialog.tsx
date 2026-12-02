// Removing a CSV source from the CMS: the files it changes, as highlighted code, before anything is written (the
// collection out of the content config, and the loader file when nothing else uses it and it is still as Stacki wrote
// it). The person's spreadsheet file is never deleted, and the tooltip on the title says so. One undo step.
import { useEffect, useState } from 'react';
import type { SourcePlan } from '../../../../shared/properties/cmsSources/csvSourceContract';
import { removeSource, sourcePlan } from '../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../../ui/errorNotices';
import Popup from '../../../ui/Popup';
import TipAnchor from '../../../ui/TipAnchor';
import { refusalText } from './addSource/AddSourceDialog';
import { ReviewChanges } from './addSource/ReviewChanges';
import { recordSourceStep, useSourceUndo } from './sourceUndo';
import './addSource/addSourceDialog.css';

export function RemoveSourceDialog(props: {
  readonly projectPath: string;
  readonly collection: string;
  readonly label: string;
  /** The title's tooltip: what stays and what goes. Undefined says a CSV source's file stays. */
  readonly tip?: string | undefined;
  readonly onRemoved: () => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const record = useSourceUndo();
  const [plan, setPlan] = useState<Extract<SourcePlan, { kind: 'plan' }> | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void sourcePlan(props.projectPath, { kind: 'remove', collection: props.collection }).then((result) => {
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
    // One plan per open dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per open
  }, [props.projectPath, props.collection]);
  const remove = async (close: () => void) => {
    if (plan === undefined) {
      return;
    }
    setBusy(true);
    const removed = await removeSource(props.projectPath, props.collection, plan.revision);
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
    props.onRemoved();
  };
  const title = translate('cmsSources.remove.title', { collection: props.label });
  return (
    <Popup className="modal add-source-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header add-source-header">
            <TipAnchor text={props.tip ?? translate('cmsSources.remove.keepsFile')}>
              <h4>{title}</h4>
            </TipAnchor>
          </div>
          <div className="modal-body add-source-body">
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
