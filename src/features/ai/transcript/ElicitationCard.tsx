// A question from Codex or OpenCode belongs to its active turn and replies over ACP, outside the composer.
import { useId, useRef, useState } from 'react';
import { AI_LIMITS } from '../../../../shared/properties/ai/aiLimits';
import type { ElicitationAnswer } from '../../../../shared/properties/ai/elicitation';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { ElicitationItem } from '../chatReducer';

export function ElicitationCard({
  item,
  live,
  onAnswer,
}: {
  readonly item: ElicitationItem;
  readonly live: boolean;
  readonly onAnswer: (answer: ElicitationAnswer) => Promise<void>;
}) {
  const titleId = useId();
  const translate = useTranslate();
  const inFlight = useRef(false);
  const [sending, setSending] = useState(false);

  const answer = async (value: ElicitationAnswer): Promise<void> => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setSending(true);
    try {
      await onAnswer(value);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  if (item.outcome !== undefined || !live) {
    return (
      <div className="ai-permission ai-permission-answered ai-ask ai-ask-done">
        <span className="ai-ask-what">{item.form.message}</span>
        <span className="ai-ask-verdict">{translate(item.outcome === 'submitted' ? 'ai.permission.verdict.answered' : 'ai.permission.verdict.stopped')}</span>
      </div>
    );
  }

  return (
    <form
      className="ai-permission ai-ask ai-elicitation"
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const entries = item.form.fields.flatMap<readonly [string, string | readonly string[]]>((field) => {
          if (field.multiple === true) {
            const selected = data.getAll(field.id).filter((value): value is string => typeof value === 'string' && value.trim() !== '');
            return selected.length === 0 ? [] : [[field.id, selected]];
          }
          const value = data.get(field.id);
          return typeof value === 'string' && value.trim() !== '' ? [[field.id, value]] : [];
        });
        void answer({ kind: 'submit', values: Object.fromEntries(entries) });
      }}
    >
      <div id={titleId} className="ai-ask-head">
        {item.form.message}
      </div>
      {item.form.fields.map((field, index) => {
        const inputId = `${titleId}-field-${index}`;
        const descriptionId = field.description === undefined ? undefined : `${inputId}-description`;
        const description =
          descriptionId === undefined ? undefined : (
            <span id={descriptionId} className="ai-elicitation-description">
              {field.description}
            </span>
          );
        return (
          <fieldset key={field.id} className="ai-elicitation-field" disabled={sending} aria-describedby={descriptionId}>
            <legend>{field.choices === undefined ? <label htmlFor={inputId}>{field.label}</label> : field.label}</legend>
            {description}
            {field.choices === undefined ? (
              <input
                className="ai-elicitation-text"
                id={inputId}
                name={field.id}
                type="text"
                required={field.required}
                maxLength={AI_LIMITS.labelCharsMax}
                aria-describedby={descriptionId}
              />
            ) : (
              field.choices.map((choice, choiceIndex) => {
                const labelId = `${inputId}-choice-${choiceIndex}`;
                const choiceDescriptionId = choice.description === undefined ? undefined : `${labelId}-description`;
                return (
                  <label key={choice.value} className="ai-elicitation-option">
                    <input
                      type={field.multiple === true ? 'checkbox' : 'radio'}
                      name={field.id}
                      value={choice.value}
                      required={field.multiple === true ? false : field.required}
                      aria-labelledby={labelId}
                      aria-describedby={choiceDescriptionId}
                    />
                    <span>
                      <span id={labelId}>{choice.label}</span>
                      {choiceDescriptionId === undefined ? undefined : (
                        <span id={choiceDescriptionId} className="ai-elicitation-description">
                          {choice.description}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })
            )}
          </fieldset>
        );
      })}
      <div className="ai-ask-actions">
        <button className="ai-allow" type="submit" disabled={sending}>
          {translate('ai.composer.send')}
        </button>
        <button className="ai-reject" type="button" disabled={sending} onClick={() => void answer({ kind: 'cancel' })}>
          {translate('ui.cancel')}
        </button>
      </div>
    </form>
  );
}
