// The New agent and Edit agent dialog of Settings > Agents (AgentsSettings.tsx): one set of fields that Stacki writes as
// a Claude file and a Codex file, in the app's own modal (Popup), wide enough that no field or placeholder is cut. The
// modal keeps focus inside it and gives it back to the button that opened it. Escape and Cancel close it, after the
// custom confirm dialog when something was edited; a press outside never closes it, so a stray click loses no typing.
// Each explanation is the (i) after its label (AgentFormField.tsx). The tools are chosen from a picker in plain words
// (agentTools/AgentToolsPicker.tsx) and are Claude's only, since a Codex agent file has no tool list. Editing an
// agent offers Delete in the header's menu. A refused field takes the error look and the first reason is one toast on
// submit: the dialog never grows a paragraph.
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentFields, PairedAgent } from '../../../shared/properties/projectAgents';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ClaudeLogo, CodexLogo } from '../../ui/agentLogos';
import { confirmDialog } from '../../ui/ConfirmDialog';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { TrashIcon } from '../../ui/Icons';
import InfoHint from '../../ui/InfoHint';
import MoreMenu from '../../ui/MoreMenu';
import Popup from '../../ui/Popup';
import { popupIsTop } from '../../ui/popupDismiss';
import TipAnchor from '../../ui/TipAnchor';
import { AgentFormField, AgentFormHeading } from './AgentFormField';
import { AgentToolsPicker } from './agentTools/AgentToolsPicker';
import { useConnectedServers } from './agentTools/useConnectedServers';
import { CLAUDE_MODEL_CHOICES, draftProblems, fieldProblemKey, fieldsOfDraft, type AgentDraft } from './agentsSettingsModel';

export type AgentFormState =
  { readonly mode: 'create'; readonly draft: AgentDraft } | { readonly mode: 'update'; readonly draft: AgentDraft; readonly pair: PairedAgent };

type TextKey = 'name' | 'description' | 'instructions' | 'claudeModel' | 'codexModel';

export function AgentDialog(props: {
  readonly projectPath: string;
  readonly form: AgentFormState;
  readonly taken: readonly string[];
  readonly onClose: () => void;
  /** Writes the fields; true when they were written and the dialog may close. */
  readonly onSave: (form: AgentFormState, fields: AgentFields) => Promise<boolean>;
  /** Deletes the agent being edited; true when it is gone and the dialog may close. */
  readonly onDelete: (form: AgentFormState) => Promise<boolean>;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState<AgentDraft>(props.form.draft);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const servers = useConnectedServers(props.projectPath);
  const surface = useRef<HTMLDivElement>(null);
  const ids = useId();
  const problems = draftProblems(draft, props.taken);
  const edited = JSON.stringify(draft) !== JSON.stringify(props.form.draft);
  // A refused field takes the error look once the form was touched; why it was refused is the toast on submit.
  const invalidOf = (field: string): boolean => touched && problems.some((each) => each.field === field);
  const change = (key: TextKey, value: string): void => {
    setDraft((current) => ({ ...current, [key]: value }));
    setTouched(true);
  };
  const updating = props.form.mode === 'update';
  // The dialog opens with the caret in its first field to fill (the name, or the description when the name is fixed),
  // not on the title's (i), whose tip would cover the fields the moment the dialog appears.
  useEffect(() => {
    const first = surface.current?.querySelector<HTMLInputElement>('.agents-dialog-body input:not(:disabled)');
    first?.focus();
  }, []);
  const title = updating ? translate('settings.agents.form.editTitle', { name: draft.name }) : translate('settings.agents.form.title');
  return (
    <Popup ref={surface} className="modal agents-dialog" label={title} dismissible={false} onClose={props.onClose}>
      {({ close }) => (
        <DialogBody
          surface={surface}
          edited={edited}
          onRequestClose={close}
          render={(requestClose) => (
            <form
              className="agents-dialog-form"
              onSubmit={(event) => {
                event.preventDefault();
                setTouched(true);
                const first = problems[0];
                if (first !== undefined) {
                  // Every refused field wears the error look; the first reason is said once.
                  reportErrorToast(translate(fieldProblemKey(first)));
                } else if (!busy) {
                  setBusy(true);
                  void props
                    .onSave(props.form, fieldsOfDraft(draft))
                    .then((saved) => {
                      if (saved) {
                        close();
                      }
                    })
                    .finally(() => setBusy(false));
                }
              }}
            >
              <div className="modal-header agents-dialog-header">
                <span className="agents-dialog-title">
                  {title}
                  <InfoHint text={translate('settings.agents.form.intro')} label={translate('settings.agents.form.moreAbout', { label: title })} />
                </span>
                {updating && (
                  <MoreMenu
                    className="agents-dialog-more"
                    title={translate('instructionsPanel.rowOptions', { label: draft.name })}
                    items={[
                      {
                        label: translate('settings.agents.delete.label', { name: draft.name }),
                        icon: <TrashIcon size={13} />,
                        danger: true,
                        onSelect: () => {
                          void props.onDelete(props.form).then((deleted) => {
                            if (deleted) {
                              close();
                            }
                          });
                        },
                      },
                    ]}
                  />
                )}
              </div>
              <div className="modal-body agents-dialog-body">
                <AgentFormField
                  id={`${ids}-name`}
                  label={translate('settings.agents.form.name')}
                  tip={translate('settings.agents.form.nameHint')}
                  invalid={invalidOf('name')}
                >
                  {(describedBy) => (
                    <input
                      id={`${ids}-name`}
                      aria-invalid={invalidOf('name') ? true : undefined}
                      aria-describedby={describedBy}
                      type="text"
                      value={draft.name}
                      disabled={updating}
                      spellCheck={false}
                      placeholder={translate('settings.agents.form.namePlaceholder')}
                      onChange={(event) => change('name', event.target.value)}
                    />
                  )}
                </AgentFormField>
                <AgentFormField
                  id={`${ids}-description`}
                  label={translate('settings.agents.form.description')}
                  tip={translate('settings.agents.form.descriptionHint')}
                  invalid={invalidOf('description')}
                >
                  {(describedBy) => (
                    <input
                      id={`${ids}-description`}
                      aria-invalid={invalidOf('description') ? true : undefined}
                      aria-describedby={describedBy}
                      type="text"
                      value={draft.description}
                      placeholder={translate('settings.agents.form.descriptionPlaceholder')}
                      onChange={(event) => change('description', event.target.value)}
                    />
                  )}
                </AgentFormField>
                <AgentFormField id={`${ids}-instructions`} label={translate('settings.agents.form.instructions')} invalid={invalidOf('instructions')}>
                  {() => (
                    <textarea
                      id={`${ids}-instructions`}
                      aria-invalid={invalidOf('instructions') ? true : undefined}
                      rows={12}
                      value={draft.instructions}
                      onChange={(event) => change('instructions', event.target.value)}
                    />
                  )}
                </AgentFormField>
                <AgentFormField
                  id={`${ids}-tools`}
                  label={translate('settings.agents.form.tools')}
                  tip={translate('settings.agents.form.toolsHint')}
                  after={
                    <TipAnchor text={translate('settings.agents.form.claudeOnlyTip')}>
                      <span className="agents-provider-chip">
                        <ClaudeLogo size={11} />
                        {translate('settings.agents.form.claudeOnly')}
                      </span>
                    </TipAnchor>
                  }
                  invalid={invalidOf('tools')}
                >
                  {(describedBy) => (
                    <AgentToolsPicker
                      id={`${ids}-tools`}
                      value={draft.tools}
                      servers={servers}
                      invalid={invalidOf('tools')}
                      describedBy={describedBy}
                      // Choosing tools first does not mark the empty name and description as refused: only typing or submitting does.
                      onChange={(tools) => setDraft((current) => ({ ...current, tools }))}
                    />
                  )}
                </AgentFormField>
                <div className="agents-model" role="group" aria-labelledby={`${ids}-model`}>
                  <AgentFormHeading id={`${ids}-model`} label={translate('settings.agents.form.model')} tip={translate('settings.agents.form.modelHint')} />
                  <div className="agents-model-fields">
                    <AgentFormField
                      id={`${ids}-claudeModel`}
                      label={translate('settings.agents.form.modelClaude')}
                      icon={<ClaudeLogo size={12} />}
                      invalid={invalidOf('claudeModel')}
                    >
                      {() => (
                        <Dropdown
                          ariaLabel={translate('settings.agents.form.claudeModel')}
                          value={draft.claudeModel}
                          options={CLAUDE_MODEL_CHOICES.map((choice) => ({
                            value: choice,
                            label: choice === '' ? translate('settings.agents.form.modelDefault') : choice,
                          }))}
                          onChange={(value) => change('claudeModel', value)}
                        />
                      )}
                    </AgentFormField>
                    <AgentFormField
                      id={`${ids}-codexModel`}
                      label={translate('settings.agents.form.modelCodex')}
                      icon={<CodexLogo size={12} />}
                      invalid={invalidOf('codexModel')}
                    >
                      {() => (
                        <input
                          id={`${ids}-codexModel`}
                          aria-invalid={invalidOf('codexModel') ? true : undefined}
                          aria-label={translate('settings.agents.form.codexModel')}
                          type="text"
                          value={draft.codexModel}
                          spellCheck={false}
                          placeholder={translate('settings.agents.form.modelDefault')}
                          onChange={(event) => change('codexModel', event.target.value)}
                        />
                      )}
                    </AgentFormField>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={requestClose}>
                  {translate('settings.agents.form.cancel')}
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  {updating ? translate('settings.agents.form.save') : translate('settings.agents.form.create')}
                </button>
              </div>
            </form>
          )}
        />
      )}
    </Popup>
  );
}

// The dialog's close paths. Cancel and Escape ask before throwing edits away; Escape is taken only while this dialog is
// the top layer, so an open menu inside it (the tool picker, the model list) closes first.
function DialogBody(props: {
  readonly surface: RefObject<HTMLDivElement>;
  readonly edited: boolean;
  readonly onRequestClose: () => void;
  readonly render: (requestClose: () => void) => ReactNode;
}) {
  const translate = useTranslate();
  const { surface, edited, onRequestClose } = props;
  const asking = useRef(false);
  const requestClose = (): void => {
    if (!edited) {
      onRequestClose();
      return;
    }
    if (asking.current) {
      return;
    }
    asking.current = true;
    void confirmDialog({
      title: translate('settings.agents.form.discard.title'),
      body: translate('settings.agents.form.discard.body'),
      confirmLabel: translate('settings.agents.form.discard.confirm'),
      cancelLabel: translate('settings.agents.form.discard.keep'),
      danger: true,
    }).then((answer) => {
      asking.current = false;
      if (answer !== false) {
        onRequestClose();
      }
    });
  };
  const latest = useRef(requestClose);
  latest.current = requestClose;
  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (popupIsTop(surface.current)) {
        event.preventDefault();
        latest.current();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [surface]);
  return <>{props.render(requestClose)}</>;
}
