// The Add source dialog: the steps every source kind shares. Choose a kind (skipped when the menu already chose
// one), the kind's own step (sourceSteps.ts), Review changes (every file as highlighted code, nothing written yet),
// then done. Adding writes exactly what was reviewed, as one undo step. The dialog opens on its first frame: what it
// reads from the project arrives into skeleton rows, never a blank or a spinner. Refusals are toasts; explanations
// are tooltips; no paragraph is ever appended under a control.
//
// A content config written in a way Stacki will not change is shown as it is: "Set in code", with the file to open,
// and nothing to add.
import { useEffect, useState } from 'react';
import type { SourcePlan, SourceStart } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { sourceDescriptor, type GeneratedSourceKind } from '../../../../../shared/properties/cmsSources/sourceKinds';
import { sourcePlan, sourceStart } from '../../../../ipc/remoteSource';
import { useTranslate, useTranslateDescribed } from '../../../../lib/i18n/useTranslate';
import type { Translator } from '../../../../lib/i18n/localeContext';
import { reportErrorToast } from '../../../../ui/errorNotices';
import { CloseIcon, CodeIcon } from '../../../../ui/Icons';
import Popup from '../../../../ui/Popup';
import { SkeletonRows } from '../../../../ui/Skeleton';
import TipAnchor from '../../../../ui/TipAnchor';
import { SourceKindIcon } from '../sourceIcons';
import { recordSourceStep, useSourceUndo } from '../sourceUndo';
import { ReviewChanges } from './ReviewChanges';
import { registeredKinds, sourceStepOf, sourceStepUnavailable, type ReadyToReview } from './sourceSteps';
import { StepCancelContext, type StepPrimary } from './StepFooter';
import './addSourceDialog.css';

type Phase =
  | { readonly kind: 'choose' }
  | { readonly kind: 'step'; readonly source: GeneratedSourceKind; readonly previous: ReadyToReview | undefined }
  | { readonly kind: 'review'; readonly source: GeneratedSourceKind; readonly ready: ReadyToReview; readonly plan: SourcePlan | undefined }
  | { readonly kind: 'done'; readonly source: GeneratedSourceKind; readonly collection: string };

export interface AddSourceDialogProps {
  readonly projectPath: string;
  /** The kind chosen in the menu; undefined opens on the list of kinds. */
  readonly kind: GeneratedSourceKind | undefined;
  /** Opens a project file in the code view; absent where the host has none (then "Set in code" stands alone). */
  readonly onOpenFile: ((path: string) => void) | undefined;
  /** The new collection, to show and open once it is added. */
  readonly onAdded: (collection: string) => void;
  readonly onClose: () => void;
}

export function AddSourceDialog(props: AddSourceDialogProps) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const record = useSourceUndo();
  const start = useSourceStart(props.projectPath, props.onClose);
  const [phase, setPhase] = useState<Phase>(props.kind === undefined ? { kind: 'choose' } : { kind: 'step', source: props.kind, previous: undefined });
  const [busy, setBusy] = useState(false);
  const review = async (source: GeneratedSourceKind, ready: ReadyToReview) => {
    setPhase({ kind: 'review', source, ready, plan: undefined });
    const plan = await sourcePlan(props.projectPath, ready.request);
    if (!plan.ok) {
      reportErrorToast(translateDescribed(plan));
      setPhase({ kind: 'step', source, previous: ready });
      return;
    }
    if (plan.value.kind === 'refused') {
      reportErrorToast(refusalText(plan.value, translate));
      setPhase({ kind: 'step', source, previous: ready });
      return;
    }
    setPhase({ kind: 'review', source, ready, plan: plan.value });
  };
  const add = async (source: GeneratedSourceKind, ready: ReadyToReview, plan: Extract<SourcePlan, { kind: 'plan' }>) => {
    setBusy(true);
    const added = await ready.add(plan.revision);
    setBusy(false);
    if (!added.ok) {
      reportErrorToast(translateDescribed(added));
      return;
    }
    recordSourceStep(record, {
      projectPath: props.projectPath,
      token: added.value.undo,
      label: 'cmsSources.undo.add',
      translate,
      translateDescribed,
      after: () => undefined,
    });
    setPhase({ kind: 'done', source, collection: ready.collection });
    props.onAdded(ready.collection);
  };
  return (
    <Popup className="modal add-source-dialog" role="dialog" label={titleOf(phase, translate)} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header add-source-header">
            {phase.kind !== 'choose' && <SourceKindIcon kind={phase.source} size={14} />}
            <h4>{titleOf(phase, translate)}</h4>
            <StepMarks phase={phase} translate={translate} />
            <button type="button" className="ghost" aria-label={translate('ui.close')} data-tooltip={translate('ui.close')} onClick={close}>
              <CloseIcon size={13} />
            </button>
          </div>
          <PhaseBody
            {...props}
            phase={phase}
            start={start}
            busy={busy}
            onChoose={(source) => setPhase({ kind: 'step', source, previous: undefined })}
            onReview={(source, ready) => void review(source, ready)}
            onBack={(source, ready) => setPhase({ kind: 'step', source, previous: ready })}
            onAdd={(source, ready, plan) => void add(source, ready, plan)}
            close={close}
          />
        </>
      )}
    </Popup>
  );
}

// What the dialog reads first. It opens at once with skeleton rows; a read that fails is a toast and the dialog closes.
function useSourceStart(projectPath: string, onClose: () => void): SourceStart | undefined {
  const translateDescribed = useTranslateDescribed();
  const [start, setStart] = useState<SourceStart | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void sourceStart(projectPath).then((result) => {
      if (!current) {
        return;
      }
      if (result.ok) {
        setStart(result.value);
      } else {
        reportErrorToast(translateDescribed(result));
        onClose();
      }
    });
    return () => {
      current = false;
    };
    // Read once per open: the dialog is mounted for one add.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read per open dialog
  }, [projectPath]);
  return start;
}

function PhaseBody(
  props: AddSourceDialogProps & {
    readonly phase: Phase;
    readonly start: SourceStart | undefined;
    readonly busy: boolean;
    readonly onChoose: (source: GeneratedSourceKind) => void;
    readonly onReview: (source: GeneratedSourceKind, ready: ReadyToReview) => void;
    readonly onBack: (source: GeneratedSourceKind, ready: ReadyToReview) => void;
    readonly onAdd: (source: GeneratedSourceKind, ready: ReadyToReview, plan: Extract<SourcePlan, { kind: 'plan' }>) => void;
    readonly close: () => void;
  },
) {
  const translate = useTranslate();
  const { phase, start } = props;
  if (start === undefined) {
    return (
      <div className="modal-body add-source-body" aria-busy="true">
        <SkeletonRows count={5} />
      </div>
    );
  }
  if (start.config.kind === 'code' && phase.kind !== 'done') {
    return <ConfigInCode path={start.config.path} onOpenFile={props.onOpenFile} close={props.close} />;
  }
  switch (phase.kind) {
    case 'choose':
      return <ChooseKind start={start} onChoose={props.onChoose} close={props.close} />;
    case 'step': {
      const Step = sourceStepOf(phase.source);
      if (Step === undefined) {
        return <ChooseKind start={start} onChoose={props.onChoose} close={props.close} />;
      }
      return (
        <StepCancelContext.Provider value={props.close}>
          <Step projectPath={props.projectPath} start={start} previous={phase.previous} onReady={(ready) => props.onReview(phase.source, ready)} />
        </StepCancelContext.Provider>
      );
    }
    case 'review': {
      const plan = phase.plan?.kind === 'plan' ? phase.plan : undefined;
      return (
        <>
          <div className="modal-body add-source-body">
            <ReviewChanges files={plan?.files} />
          </div>
          <DialogFooter
            secondary={{ label: translate('cmsSources.dialog.back'), onClick: () => props.onBack(phase.source, phase.ready) }}
            primary={{
              label: translate('cmsSources.dialog.add'),
              disabled: plan === undefined || props.busy,
              onClick: () => {
                if (plan !== undefined) {
                  props.onAdd(phase.source, phase.ready, plan);
                }
              },
            }}
          />
        </>
      );
    }
    case 'done':
      return (
        <>
          <div className="modal-body add-source-body add-source-done">
            <SourceKindIcon kind={phase.source} size={24} />
            <h3>
              {translate(sourceDescriptor(phase.source).capabilities.editable ? 'cmsSources.dialog.doneTitle' : 'cmsRest.dialog.doneReadOnly', {
                collection: phase.collection,
              })}
            </h3>
          </div>
          <DialogFooter secondary={undefined} primary={{ label: translate('cmsSources.dialog.open'), disabled: false, onClick: props.close }} />
        </>
      );
    default: {
      const exhaustive: never = phase;
      return exhaustive;
    }
  }
}

function ChooseKind(props: { readonly start: SourceStart; readonly onChoose: (source: GeneratedSourceKind) => void; readonly close: () => void }) {
  const translate = useTranslate();
  return (
    <>
      <div className="modal-body add-source-body">
        <div className="add-source-kinds" role="list">
          {registeredKinds().map((kind) => {
            // Every kind Stacki writes a loader for needs the content layer (Astro 5 or later).
            const unavailable = sourceStepUnavailable(kind);
            const reason =
              props.start.support.kind === 'unsupported'
                ? supportText(props.start.support.reason, translate)
                : unavailable === undefined
                  ? undefined
                  : translate(unavailable);
            const disabled = reason !== undefined;
            return (
              <TipAnchor key={kind} text={reason}>
                <button type="button" role="listitem" className="add-source-kind" disabled={disabled} onClick={() => props.onChoose(kind)}>
                  <SourceKindIcon kind={kind} size={16} />
                  <span className="add-source-kind-text">
                    <span className="add-source-kind-label">{translate(sourceDescriptor(kind).labelKey)}</span>
                    <span className="add-source-kind-description">{translate(kindDescriptionKey(kind))}</span>
                  </span>
                </button>
              </TipAnchor>
            );
          })}
        </div>
      </div>
      <DialogFooter secondary={{ label: translate('ui.cancel'), onClick: props.close }} primary={undefined} />
    </>
  );
}

function ConfigInCode(props: { readonly path: string; readonly onOpenFile: ((path: string) => void) | undefined; readonly close: () => void }) {
  const translate = useTranslate();
  const open = props.onOpenFile;
  return (
    <>
      <div className="modal-body add-source-body">
        <TipAnchor text={translate('cmsSources.dialog.configCodeTip')}>
          <div className="add-source-config-code">
            <CodeIcon size={14} />
            <span className="add-source-file-path">{props.path}</span>
            <span className="add-source-file-action">{translate('props.field.setInCode')}</span>
          </div>
        </TipAnchor>
      </div>
      <DialogFooter
        secondary={{ label: translate('ui.close'), onClick: props.close }}
        primary={
          open === undefined
            ? undefined
            : {
                label: translate('cmsSources.dialog.openFile'),
                disabled: false,
                onClick: () => {
                  open(props.path);
                  props.close();
                },
              }
        }
      />
    </>
  );
}

function DialogFooter(props: {
  readonly secondary: { readonly label: string; readonly onClick: () => void } | undefined;
  readonly primary: StepPrimary | undefined;
}) {
  return (
    <div className="modal-footer">
      {props.secondary !== undefined && (
        <button type="button" onClick={props.secondary.onClick}>
          {props.secondary.label}
        </button>
      )}
      {props.primary !== undefined && (
        <button type="button" className="primary" disabled={props.primary.disabled} onClick={props.primary.onClick}>
          {props.primary.label}
        </button>
      )}
    </div>
  );
}

// Where the person is: the kind's step, Review, Done, as three small marks filled up to the current one.
function StepMarks(props: { readonly phase: Phase; readonly translate: Translator }) {
  const index = props.phase.kind === 'choose' || props.phase.kind === 'step' ? 0 : props.phase.kind === 'review' ? 1 : 2;
  const names = [
    props.translate('cmsSources.dialog.stepSetUp'),
    props.translate('cmsSources.dialog.stepReview'),
    props.translate('cmsSources.dialog.stepDone'),
  ];
  return (
    <ol className="add-source-steps" aria-label={props.translate('cmsSources.dialog.steps')}>
      {names.map((name, step) => (
        <li key={name} className={step <= index ? 'is-reached' : ''} aria-current={step === index ? 'step' : undefined} data-tooltip={name}>
          <span className="add-source-step-name">{name}</span>
        </li>
      ))}
    </ol>
  );
}

function titleOf(phase: Phase, translate: Translator): string {
  switch (phase.kind) {
    case 'choose':
      return translate('cmsSources.dialog.title');
    case 'step':
      return translate(sourceDescriptor(phase.source).labelKey);
    case 'review':
      return translate('cmsSources.dialog.reviewTitle');
    case 'done':
      return translate('cmsSources.dialog.stepDone');
    default: {
      const exhaustive: never = phase;
      return exhaustive;
    }
  }
}

function kindDescriptionKey(kind: GeneratedSourceKind) {
  switch (kind) {
    case 'csv-file':
      return 'cmsSources.kindHint.csvFile' as const;
    case 'sheet-link':
      return 'cmsSources.kindHint.sheetLink' as const;
    case 'rest-api':
      return 'cmsSources.kindHint.restApi' as const;
    case 'rss-feed':
      return 'cmsSources.kindHint.rssFeed' as const;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** The sentence a kind's menu row and the dialog show under its name. */
export function kindHint(kind: GeneratedSourceKind, translate: Translator): string {
  return translate(kindDescriptionKey(kind));
}

/** Why sources cannot be added here, in words. */
export function supportText(reason: 'needs-astro-5' | 'astro-missing', translate: Translator): string {
  return translate(reason === 'needs-astro-5' ? 'cmsSources.support.needsAstro5' : 'cmsSources.support.astroMissing');
}

function refusalText(plan: Extract<SourcePlan, { kind: 'refused' }>, translate: Translator): string {
  const subject = plan.subject ?? '';
  switch (plan.reason) {
    case 'needs-astro-5':
    case 'astro-missing':
      return supportText(plan.reason, translate);
    case 'config-code':
      return translate('cmsSources.refusal.configCode');
    case 'name-taken':
      return translate('cmsSources.refusal.nameTaken', { subject });
    case 'already-added':
      return translate('cmsSources.refusal.alreadyAdded', { subject });
    case 'file-missing':
      return translate('cmsSources.refusal.fileMissing', { subject });
    case 'file-exists':
      return translate('cmsSources.refusal.fileExists', { subject });
    case 'file-unreadable':
      return translate('cmsSources.refusal.fileUnreadable', { subject });
    case 'not-a-source':
      return translate('cmsSources.refusal.notASource', { subject });
    case 'id-column-missing':
      return translate('cmsSources.csv.idColumnMissing');
    case 'address-problems':
      return translate('cmsSources.refusal.addressProblems', { subject });
    case 'columns-changed':
      return translate('cmsSources.refusal.columnsChanged', { subject });
    case 'loader-foreign':
      return translate('cmsSources.refusal.loaderForeign', { subject });
    case 'changed':
      return translate('cmsSources.refusal.changed');
    default: {
      const exhaustive: never = plan.reason;
      return exhaustive;
    }
  }
}

export { refusalText };
