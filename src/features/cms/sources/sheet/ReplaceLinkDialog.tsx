// Replace link…: point a sheet source at another link with the same columns (a copy of the sheet, its published
// version, a moved CSV file). Paste the link, review the change as highlighted code (only the link in the content
// config, and the saved copy's rows when the source keeps one), then Replace: one undo step. A link with other
// columns is refused as a toast, since pages bound to this source name its columns. The title's tooltip says so.
import { useState } from 'react';
import type { SourcePlan } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { sheetLinkProblemText } from '../../../../../shared/properties/cmsSources/sheet/sheetLinkWords';
import { parseSheetLink } from '../../../../../shared/properties/cmsSources/sheet/sheetLink';
import { sourcePlan } from '../../../../ipc/remoteSource';
import { replaceSheetLink, sheetPreview } from '../../../../ipc/sheetSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import { reportErrorToast } from '../../../../ui/errorNotices';
import Popup from '../../../../ui/Popup';
import TipAnchor from '../../../../ui/TipAnchor';
import { labelize } from '../../cmsSchema';
import { refusalText } from '../addSource/AddSourceDialog';
import { ReviewChanges } from '../addSource/ReviewChanges';
import { recordSourceStep, useSourceUndo } from '../sourceUndo';
import { SheetLinkField } from './SheetSourceStep';
import type { SheetLinkSummary } from '../../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import '../addSource/addSourceDialog.css';
import './sheetStep.css';

type Phase =
  | { readonly kind: 'link' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'review'; readonly link: string; readonly summary: SheetLinkSummary; readonly plan: Extract<SourcePlan, { kind: 'plan' }> };

export function ReplaceLinkDialog(props: { readonly projectPath: string; readonly collection: string; readonly onClose: () => void }) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const record = useSourceUndo();
  const [link, setLink] = useState('');
  const [phase, setPhase] = useState<Phase>({ kind: 'link' });
  const [busy, setBusy] = useState(false);
  const load = async (typed: string) => {
    const text = typed.trim();
    const parsed = parseSheetLink(text);
    if (!parsed.ok) {
      reportErrorToast(translateDescribed(sheetLinkProblemText(parsed.error)));
      return;
    }
    setPhase({ kind: 'loading' });
    const preview = await sheetPreview(props.projectPath, { link: text, fetch: 'again', delimiter: 'detect', header: 'first-row' });
    if (!preview.ok) {
      reportErrorToast(translateDescribed(preview));
      setPhase({ kind: 'link' });
      return;
    }
    const plan = await sourcePlan(props.projectPath, { kind: 'replace-sheet-link', collection: props.collection, link: text });
    if (!plan.ok) {
      reportErrorToast(translateDescribed(plan));
      setPhase({ kind: 'link' });
      return;
    }
    if (plan.value.kind === 'refused') {
      reportErrorToast(refusalText(plan.value, translate));
      setPhase({ kind: 'link' });
      return;
    }
    setPhase({ kind: 'review', link: text, summary: preview.value.link, plan: plan.value });
  };
  const replace = async (close: () => void) => {
    if (phase.kind !== 'review') {
      return;
    }
    setBusy(true);
    const replaced = await replaceSheetLink(props.projectPath, props.collection, phase.link, phase.plan.revision);
    setBusy(false);
    if (!replaced.ok) {
      reportErrorToast(translateDescribed(replaced));
      return;
    }
    recordSourceStep(record, {
      projectPath: props.projectPath,
      token: replaced.value.undo,
      label: 'cmsSheet.undo.replace',
      translate,
      translateDescribed,
      after: () => undefined,
    });
    close();
  };
  const title = translate('cmsSheet.replace.title', { collection: labelize(props.collection) });
  return (
    <Popup className="modal add-source-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header add-source-header">
            <TipAnchor text={translate('cmsSheet.replace.tip')}>
              <h4>{title}</h4>
            </TipAnchor>
          </div>
          <div className="modal-body add-source-body csv-step sheet-step">
            <SheetLinkField
              value={link}
              loading={phase.kind === 'loading'}
              loaded={phase.kind === 'review' ? phase.summary : undefined}
              onChange={(next) => {
                setLink(next);
                setPhase({ kind: 'link' });
              }}
              onLoad={(next) => void load(next)}
            />
            {phase.kind !== 'link' && <ReviewChanges files={phase.kind === 'review' ? phase.plan.files : undefined} />}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('ui.cancel')}
            </button>
            <button type="button" className="primary" disabled={phase.kind !== 'review' || busy} onClick={() => void replace(close)}>
              {translate('cmsSheet.replace.confirm')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
