// "Your own audit" for one of the project's tools: a plain form, shaped like the custom audit editor — what kind of thing
// to look for (custom Dropdown), what exactly, the message people see, and how loud it is (Error fails a build, Warning
// does not). lintCustomRule.ts turns it into the tool's own rule; when the project already sets that rule, the new
// entry is added to it instead of replacing it. Continue checks the form (a field it refuses takes the error fill and
// says why in its tooltip; a toast says it once), then hands the operation to the caller, which shows the dry run.
import { useState } from 'react';
import type { LintAudit, LintFindingSeverity, LintOperation, LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { MessageKey } from '../../../../shared/properties/i18n/messageRef';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import CodeEditor from '../../../ui/CodeEditor';
import Dropdown from '../../../ui/Dropdown';
import { reportActionToast } from '../../../ui/errorNotices';
import { CloseIcon } from '../../../ui/Icons';
import Popup from '../../../ui/Popup';
import {
  CUSTOM_RULE_KINDS,
  EMPTY_CUSTOM_RULE_FORM,
  LIGHTHOUSE_CATEGORIES,
  checkCustomRule,
  customRuleId,
  customRuleOperation,
  type CustomRuleForm,
  type CustomRuleKind,
  type LighthouseCategory,
} from './lintCustomRule';
import { SEVERITY_HINT_KEYS, SEVERITY_KEYS, toolName } from './lintText';

const KIND_KEYS: Readonly<Record<CustomRuleKind, { readonly label: MessageKey; readonly target: MessageKey; readonly placeholder: MessageKey }>> = {
  value: { label: 'auditsUi.lint.custom.kind.value', target: 'auditsUi.lint.custom.target.property', placeholder: 'auditsUi.lint.custom.placeholder.property' },
  property: {
    label: 'auditsUi.lint.custom.kind.property',
    target: 'auditsUi.lint.custom.target.properties',
    placeholder: 'auditsUi.lint.custom.placeholder.properties',
  },
  unit: { label: 'auditsUi.lint.custom.kind.unit', target: 'auditsUi.lint.custom.target.units', placeholder: 'auditsUi.lint.custom.placeholder.units' },
  import: { label: 'auditsUi.lint.custom.kind.import', target: 'auditsUi.lint.custom.target.module', placeholder: 'auditsUi.lint.custom.placeholder.module' },
  global: { label: 'auditsUi.lint.custom.kind.global', target: 'auditsUi.lint.custom.target.global', placeholder: 'auditsUi.lint.custom.placeholder.global' },
  syntax: {
    label: 'auditsUi.lint.custom.kind.syntax',
    target: 'auditsUi.lint.custom.target.selector',
    placeholder: 'auditsUi.lint.custom.placeholder.selector',
  },
  score: { label: 'auditsUi.lint.custom.kind.score', target: 'auditsUi.lint.custom.target.category', placeholder: 'auditsUi.lint.custom.placeholder.score' },
  rule: { label: 'auditsUi.lint.custom.kind.rule', target: 'auditsUi.lint.custom.target.rule', placeholder: 'auditsUi.lint.custom.placeholder.rule' },
};

const CATEGORY_KEYS: Readonly<Record<LighthouseCategory, MessageKey>> = {
  performance: 'auditsUi.filter.performance',
  accessibility: 'auditsUi.filter.accessibility',
  seo: 'auditsUi.filter.seo',
  'best-practices': 'auditsUi.lint.category.bestPractices',
};

export function LintCustomRuleDialog(props: {
  readonly tool: LintTool;
  /** The rules the tool runs now: a kind whose rule is already set adds to it. */
  readonly audits: readonly LintAudit[];
  readonly onSubmit: (operation: LintOperation, title: string) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const kinds = CUSTOM_RULE_KINDS[props.tool];
  const [form, setForm] = useState<CustomRuleForm>({ ...EMPTY_CUSTOM_RULE_FORM, kind: kinds[0] });
  const [tried, setTried] = useState(false);
  const checked = checkCustomRule(form);
  const problem = tried && !checked.ok ? checked.error : undefined;
  const keys = KIND_KEYS[form.kind];
  const title = translate('auditsUi.lint.custom.title', { tool: toolName(props.tool) });
  const submit = (close: () => void): void => {
    setTried(true);
    const ruleId = customRuleId(props.tool, form);
    const existing = props.audits.find((audit) => audit.ruleId === ruleId);
    const operation = customRuleOperation(props.tool, form, existing);
    if (!operation.ok) {
      const failure = operation.error;
      reportActionToast(
        failure.field === 'rule'
          ? translate(failure.reason === 'set-in-code' ? 'auditsUi.lint.custom.setInCode' : 'auditsUi.lint.custom.alreadySet', {
              file: failure.file,
              rule: ruleId,
            })
          : translate(problemKey(failure)),
        'error',
        [],
      );
      return;
    }
    close();
    props.onSubmit(operation.value, title);
  };
  const set = (field: 'target' | 'detail' | 'message', value: string): void => setForm((current) => ({ ...current, [field]: value }));
  return (
    <Popup className="modal lint-custom-dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header lint-picker-header">
            <h4>{title}</h4>
            <button type="button" className="ghost" aria-label={translate('ui.close')} data-tooltip={translate('ui.close')} onClick={close}>
              <CloseIcon size={13} />
            </button>
          </div>
          <div className="modal-body lint-options-body">
            <div className="lint-form-field">
              <span className="lint-form-label">{translate('auditsUi.lint.custom.lookFor')}</span>
              <Dropdown<CustomRuleKind>
                ariaLabel={translate('auditsUi.lint.custom.lookFor')}
                value={form.kind}
                options={kinds.map((kind) => ({ value: kind, label: translate(KIND_KEYS[kind].label) }))}
                onChange={(kind) => setForm((current) => ({ ...current, kind, target: '', detail: '' }))}
              />
            </div>
            {form.kind === 'score' ? (
              <div className="lint-form-row">
                <div className="lint-form-field">
                  <span className="lint-form-label">{translate(keys.target)}</span>
                  <Dropdown<LighthouseCategory>
                    ariaLabel={translate(keys.target)}
                    value={form.category}
                    options={LIGHTHOUSE_CATEGORIES.map((category) => ({ value: category, label: translate(CATEGORY_KEYS[category]) }))}
                    onChange={(category) => setForm((current) => ({ ...current, category }))}
                  />
                </div>
                <TextField
                  label={translate('auditsUi.lint.custom.lowestScore')}
                  placeholder={translate(keys.placeholder)}
                  value={form.detail}
                  invalid={problem?.field === 'detail' ? translate(problemKey(problem)) : undefined}
                  onChange={(value) => set('detail', value)}
                />
              </div>
            ) : (
              <TextField
                label={translate(keys.target)}
                placeholder={translate(keys.placeholder)}
                value={form.target}
                invalid={problem?.field === 'target' ? translate(problemKey(problem)) : undefined}
                onChange={(value) => set('target', value)}
              />
            )}
            {form.kind === 'value' && (
              <TextField
                label={translate('auditsUi.lint.custom.target.value')}
                placeholder={translate('auditsUi.lint.custom.placeholder.value')}
                value={form.detail}
                invalid={problem?.field === 'detail' ? translate(problemKey(problem)) : undefined}
                onChange={(value) => set('detail', value)}
              />
            )}
            {form.kind === 'rule' && (
              <div className="lint-form-field">
                <span className="lint-form-label">{translate('auditsUi.lint.custom.options')}</span>
                <div
                  className={`lint-options-code ${problem?.field === 'detail' ? 'invalid' : ''}`}
                  data-tooltip={problem?.field === 'detail' ? translate(problemKey(problem)) : undefined}
                >
                  <CodeEditor value={form.detail} language="json" chrome="minimal" indentation="spaces" onChange={(value) => set('detail', value)} />
                </div>
                <span className="lint-plan-muted">{translate('auditsUi.lint.options.codeHint')}</span>
              </div>
            )}
            {form.kind !== 'score' && form.kind !== 'rule' && (
              <TextField
                label={translate('auditsUi.lint.custom.message')}
                placeholder={translate('auditsUi.lint.custom.placeholder.message')}
                value={form.message}
                invalid={undefined}
                onChange={(value) => set('message', value)}
              />
            )}
            <div className="lint-form-field">
              <span className="lint-form-label">{translate('auditsUi.lint.custom.severity')}</span>
              <Dropdown<LintFindingSeverity>
                ariaLabel={translate('auditsUi.lint.custom.severity')}
                value={form.severity}
                optionLayout="stacked"
                options={(['error', 'warning'] as const).map((severity) => ({
                  value: severity,
                  label: translate(SEVERITY_KEYS[severity]),
                  description: translate(SEVERITY_HINT_KEYS[severity]),
                }))}
                onChange={(severity) => setForm((current) => ({ ...current, severity }))}
              />
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={close}>{translate('ui.cancel')}</button>
            <button className="primary" onClick={() => submit(close)}>
              {translate('ui.continue')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

function TextField(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  /** Why the field is refused, shown as its tooltip; undefined when it is fine. */
  readonly invalid: string | undefined;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="lint-form-field">
      <span className="lint-form-label">{props.label}</span>
      <input
        className={props.invalid === undefined ? undefined : 'invalid'}
        aria-invalid={props.invalid !== undefined}
        data-tooltip={props.invalid}
        placeholder={props.placeholder}
        value={props.value}
        spellCheck={false}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      />
    </label>
  );
}

function problemKey(problem: Exclude<ReturnType<typeof checkCustomRule>, { ok: true }>['error']): MessageKey {
  switch (problem.reason) {
    case 'empty':
      return 'auditsUi.lint.custom.problem.empty';
    case 'spaces':
      return 'auditsUi.lint.custom.problem.spaces';
    case 'score':
      return 'auditsUi.lint.custom.problem.score';
    case 'json':
      return 'auditsUi.lint.options.codeInvalid';
    case 'not-list':
      return 'auditsUi.lint.custom.problem.notList';
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
