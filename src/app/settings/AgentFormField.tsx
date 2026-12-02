// One field of the agent dialog (AgentDialog.tsx): its label, an (i) after it when it needs explaining, and the control
// beneath. The label is plain text; the explanation lives in the (i)'s tooltip (InfoHint: hover or keyboard focus, named
// "More about <label>"), never in a paragraph, and is also the control's description for a screen reader.
import { useId, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import InfoHint from '../../ui/InfoHint';

export function AgentFormField(props: {
  /** The control's id, which the label names. */
  readonly id: string;
  readonly label: string;
  /** A mark before the label's text: the provider a field is for. */
  readonly icon?: ReactNode;
  /** The explanation, in the (i)'s tooltip. */
  readonly tip?: string | undefined;
  /** Something after the label and its (i): the Claude only chip. */
  readonly after?: ReactNode;
  /** The field was refused: its control takes the error look (a fill, not a border). */
  readonly invalid: boolean;
  /** The control, given the id of the explanation to describe itself by. */
  readonly children: (describedBy: string | undefined) => ReactNode;
}) {
  assert(props.label.length > 0, 'AgentFormField: a field has a label');
  assert(props.tip === undefined || props.tip.length > 0, 'AgentFormField: an explanation is not empty');
  const translate = useTranslate();
  const tipId = useId();
  return (
    <div className="agents-field" data-invalid={props.invalid ? '' : undefined}>
      <span className="agents-field-label">
        <label htmlFor={props.id}>
          {props.icon}
          {props.label}
        </label>
        {props.tip !== undefined && <InfoHint text={props.tip} label={translate('settings.agents.form.moreAbout', { label: props.label })} />}
        {props.after}
      </span>
      {props.children(props.tip === undefined ? undefined : tipId)}
      {props.tip !== undefined && (
        <span id={tipId} className="info-hint-text">
          {props.tip}
        </span>
      )}
    </div>
  );
}

/** A heading over a group of fields, with its (i), as a field's label has. */
export function AgentFormHeading(props: { readonly id: string; readonly label: string; readonly tip: string }) {
  const translate = useTranslate();
  return (
    <span className="agents-field-label">
      <span id={props.id} className="agents-heading">
        {props.label}
      </span>
      <InfoHint text={props.tip} label={translate('settings.agents.form.moreAbout', { label: props.label })} />
    </span>
  );
}
