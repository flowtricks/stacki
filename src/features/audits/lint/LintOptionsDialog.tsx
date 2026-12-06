// Editing a lint audit's options: a friendly field where the option's meaning is plain (lintOptionFields.ts: a score,
// a limit, a list of words), and the options as code (JSON, highlighted, in the app's code editor) for any other shape,
// or when the person opens "Edit as code". Nothing is written here: Continue checks the value (a field that does not
// take it, or JSON that is not a list, takes the error fill with the reason in its tooltip and a toast), then hands the
// options to the caller, which shows the dry run before anything changes.
import { useState } from 'react';
import type { Data } from '../../../../shared/core/boundary';
import type { LintAudit } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import CodeEditor from '../../../ui/CodeEditor';
import { reportActionToast } from '../../../ui/errorNotices';
import { CloseIcon } from '../../../ui/Icons';
import Popup from '../../../ui/Popup';
import { parseOptionsText } from './lintCustomRule';
import { fieldText, optionField, optionsText, optionsWithField, type OptionField } from './lintOptionFields';

export function LintOptionsDialog(props: {
  readonly audit: LintAudit;
  readonly title: string;
  readonly onSubmit: (options: readonly Data[]) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const field = optionField(props.audit);
  const [mode, setMode] = useState<'field' | 'code'>(field === undefined ? 'code' : 'field');
  const [text, setText] = useState(field === undefined ? '' : fieldText(field));
  const [code, setCode] = useState(optionsText(props.audit.options));
  const fieldOptions = field === undefined ? undefined : optionsWithField(props.audit, field, text);
  const codeOptions = parseOptionsText(code);
  const problem =
    mode === 'field'
      ? fieldOptions === undefined
        ? translate('auditsUi.lint.options.fieldInvalid')
        : undefined
      : codeOptions.ok
        ? undefined
        : translate('auditsUi.lint.options.codeInvalid');
  const submit = (close: () => void): void => {
    const options = mode === 'field' ? fieldOptions : codeOptions.ok ? codeOptions.value : undefined;
    if (options === undefined) {
      reportActionToast(problem ?? translate('auditsUi.lint.options.codeInvalid'), 'error', []);
      return;
    }
    close();
    props.onSubmit(options);
  };
  return (
    <Popup className="modal lint-options-dialog" label={props.title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header lint-picker-header">
            <h4>{props.title}</h4>
            <button type="button" className="ghost" aria-label={translate('ui.close')} data-tooltip={translate('ui.close')} onClick={close}>
              <CloseIcon size={13} />
            </button>
          </div>
          <div className="modal-body lint-options-body">
            {mode === 'field' && field !== undefined && (
              <label className="lint-form-field">
                <span className="lint-form-label">{translate(fieldLabel(field))}</span>
                <input
                  className={fieldOptions === undefined ? 'invalid' : undefined}
                  aria-invalid={fieldOptions === undefined}
                  data-tooltip={fieldOptions === undefined ? problem : undefined}
                  inputMode={field.kind === 'words' ? 'text' : 'decimal'}
                  value={text}
                  onChange={(event) => setText(event.currentTarget.value)}
                />
                <span className="lint-plan-muted">{translate(fieldHint(field))}</span>
              </label>
            )}
            {mode === 'code' && (
              <div className={`lint-options-code ${codeOptions.ok ? '' : 'invalid'}`} data-tooltip={codeOptions.ok ? undefined : problem}>
                <CodeEditor value={code} language="json" chrome="minimal" indentation="spaces" onChange={(next) => setCode(next)} />
              </div>
            )}
            {mode === 'code' && <span className="lint-plan-muted">{translate('auditsUi.lint.options.codeHint')}</span>}
          </div>
          <div className="modal-footer">
            {field !== undefined && (
              <button className="lint-footer-start" onClick={() => setMode(mode === 'field' ? 'code' : 'field')}>
                {mode === 'field' ? translate('auditsUi.lint.options.asCode') : translate('auditsUi.lint.options.asField')}
              </button>
            )}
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

function fieldLabel(field: OptionField) {
  switch (field.kind) {
    case 'min-score':
      return 'auditsUi.lint.options.minScore' as const;
    case 'max-value':
      return 'auditsUi.lint.options.maxValue' as const;
    case 'number':
      return 'auditsUi.lint.options.number' as const;
    case 'words':
      return 'auditsUi.lint.options.words' as const;
    default: {
      const exhaustive: never = field;
      return exhaustive;
    }
  }
}

function fieldHint(field: OptionField) {
  switch (field.kind) {
    case 'min-score':
      return 'auditsUi.lint.options.minScoreHint' as const;
    case 'max-value':
      return 'auditsUi.lint.options.maxValueHint' as const;
    case 'number':
      return 'auditsUi.lint.options.numberHint' as const;
    case 'words':
      return 'auditsUi.lint.options.wordsHint' as const;
    default: {
      const exhaustive: never = field;
      return exhaustive;
    }
  }
}
