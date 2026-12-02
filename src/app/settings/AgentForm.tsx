// The New agent and Edit fields form of Settings > Agents (AgentsSettings.tsx): one set of fields that Stacki writes
// as a Claude file and a Codex file. Each explanation is a tooltip on its label's text (AgentFormField.tsx); the
// tools are chosen from a picker in plain words (agentTools/AgentToolsPicker.tsx) and are Claude's only, since a
// Codex agent file has no tool list; the two models sit under one Model heading. A refused field takes the error look
// and the first reason is one toast on submit: the form never grows a paragraph.
import { useId, useState } from 'react';
import type { AgentFields, PairedAgent } from '../../../shared/properties/projectAgents';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ClaudeLogo, CodexLogo } from '../../ui/agentLogos';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { SettingsSection } from './SettingsLayout';
import { AgentFormField, AgentFormHeading } from './AgentFormField';
import { AgentToolsPicker } from './agentTools/AgentToolsPicker';
import { useConnectedServers } from './agentTools/useConnectedServers';
import { CLAUDE_MODEL_CHOICES, draftProblems, fieldProblemKey, fieldsOfDraft, type AgentDraft } from './agentsSettingsModel';

export type AgentFormState =
  { readonly mode: 'create'; readonly draft: AgentDraft } | { readonly mode: 'update'; readonly draft: AgentDraft; readonly pair: PairedAgent };

type TextKey = 'name' | 'description' | 'instructions' | 'claudeModel' | 'codexModel';

export function AgentForm(props: {
  readonly projectPath: string;
  readonly form: AgentFormState;
  readonly taken: readonly string[];
  readonly onCancel: () => void;
  readonly onSave: (form: AgentFormState, fields: AgentFields) => Promise<void>;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState<AgentDraft>(props.form.draft);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const servers = useConnectedServers(props.projectPath);
  const ids = useId();
  const problems = draftProblems(draft, props.taken);
  // A refused field takes the error look once the form was touched; why it was refused is the toast on submit.
  const invalidOf = (field: string): boolean => touched && problems.some((each) => each.field === field);
  const change = (key: TextKey, value: string): void => {
    setDraft((current) => ({ ...current, [key]: value }));
    setTouched(true);
  };
  const updating = props.form.mode === 'update';
  return (
    <SettingsSection
      title={updating ? translate('settings.agents.form.editTitle', { name: draft.name }) : translate('settings.agents.form.title')}
      titleTip={translate('settings.agents.form.intro')}
    >
      <form
        className="agents-card agents-form"
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          const first = problems[0];
          if (first !== undefined) {
            // Every refused field wears the error look; the first reason is said once.
            reportErrorToast(translate(fieldProblemKey(first)));
          } else if (!busy) {
            setBusy(true);
            void props.onSave(props.form, fieldsOfDraft(draft)).finally(() => setBusy(false));
          }
        }}
      >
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
              rows={8}
              value={draft.instructions}
              onChange={(event) => change('instructions', event.target.value)}
            />
          )}
        </AgentFormField>
        <AgentFormField
          id={`${ids}-tools`}
          label={translate('settings.agents.form.tools')}
          tip={translate('settings.agents.form.toolsHint')}
          mark={
            <span className="agents-field-mark" role="img" aria-label={translate('settings.agents.form.claudeOnly')}>
              <ClaudeLogo size={12} />
            </span>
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
              mark={<ClaudeLogo size={12} />}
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
              mark={<CodexLogo size={12} />}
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
        <div className="agents-actions">
          <button type="button" onClick={props.onCancel}>
            {translate('settings.agents.form.cancel')}
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {updating ? translate('settings.agents.form.save') : translate('settings.agents.form.create')}
          </button>
        </div>
      </form>
    </SettingsSection>
  );
}
