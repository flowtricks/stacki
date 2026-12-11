// Renaming a lint audit (Settings → Audits, a row's ⋯ → Rename…): one field holding the name shown now, with the
// original as its placeholder. Emptied, or typed back to the original, the audit goes back to its own name. The rule id
// is shown under the field: it never changes.
import { useState, type FormEvent } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CloseIcon } from '../../../ui/Icons';
import Popup from '../../../ui/Popup';

export function LintRenameDialog(props: {
  readonly ruleId: string;
  /** The title shown now: the person's name, or the original. */
  readonly title: string;
  /** The title without a name of the person's. */
  readonly original: string;
  /** The new name, or undefined for the original. */
  readonly onSubmit: (name: string | undefined) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const heading = translate('auditsUi.lint.rename.title');
  const [text, setText] = useState(props.title);
  const submit = (event: FormEvent, close: () => void): void => {
    event.preventDefault();
    // One line: a pasted line break becomes a space.
    const name = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
    close();
    props.onSubmit(name.length === 0 || name === props.original ? undefined : name);
  };
  return (
    <Popup className="modal lint-rename-dialog" label={heading} onClose={props.onClose}>
      {({ close }) => (
        <form onSubmit={(event) => submit(event, close)}>
          <div className="modal-header lint-picker-header">
            <h4>{heading}</h4>
            <button
              type="button"
              className="ghost"
              data-no-first-focus=""
              aria-label={translate('ui.close')}
              data-tooltip={translate('ui.close')}
              onClick={close}
            >
              <CloseIcon size={13} />
            </button>
          </div>
          <div className="modal-body">
            <label className="lint-form-field">
              <span className="lint-form-label">{translate('auditsUi.lint.rename.label')}</span>
              <input
                value={text}
                placeholder={props.original}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setText(event.currentTarget.value)}
              />
              <span className="lint-rule-id">{props.ruleId}</span>
              <span className="lint-plan-muted">{translate('auditsUi.lint.rename.hint')}</span>
            </label>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('ui.cancel')}
            </button>
            <button type="submit" className="primary">
              {translate('auditsUi.lint.rename.apply')}
            </button>
          </div>
        </form>
      )}
    </Popup>
  );
}
