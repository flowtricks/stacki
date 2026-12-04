// The single-value controls of a Config row: a switch, a choice, a short text and a number. Each shows the value
// in effect as plain words: what the config writes, else Astro's default (selected in a dropdown, the placeholder
// of a field), never a "Default:" prefix; the row's blue set label (and its reset menu) says whether it is the default. A
// control never writes: it proposes a change, the screen reviews it first. Typed text is checked against the
// option's own rules on commit; a value that fails is refused with a toast.
import { useEffect, useState, type KeyboardEvent } from 'react';
import type { ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import { parseOptionValue } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigChange, OptionView } from '../../../shared/properties/configOptions/configOptionsContract';
import type { ConfigLiteral } from '../../../shared/properties/configOptions/optionTypes';
import { parseTextValue } from '../../../shared/properties/configOptions/textFormats';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { Switch } from '../../ui/Switch';
import { choiceText, fallbackText, literalText, optionLabel, placeholderText } from './configText';

export interface ControlProps {
  readonly option: ConfigOption;
  readonly view: OptionView;
  readonly disabled: boolean;
  readonly propose: (changes: readonly ConfigChange[]) => void;
}

const UNSET = '\u0000unset';

function currentValue(view: OptionView): ConfigLiteral | undefined {
  return view.state === 'value' ? view.value : undefined;
}

export function SwitchControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const value = currentValue(view);
  const checked = typeof value === 'boolean' ? value : option.fallback === true;
  return <Switch label={optionLabel(translate, option)} checked={checked} disabled={disabled} onToggle={() => propose([{ id: option.id, value: !checked }])} />;
}

export function ChoiceControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const choices = option.type.kind === 'choice' ? option.type.choices : [];
  const written = choices.find((choice) => choice === currentValue(view));
  // The value in effect: what is written, else Astro's default when it is one of the choices, else a row that
  // names the default in words ("Astro decides", "Not set") and stands for "nothing written".
  const fallback = choices.find((choice) => choice === option.fallback);
  const shown = written ?? fallback;
  // Choices with a second line read as the result they give, with Astro's default marked.
  const descriptions = option.curated?.choiceDescriptions;
  const options = [
    ...(fallback === undefined ? [{ value: UNSET, label: fallbackText(translate, option) }] : []),
    ...choices.map((choice) => {
      const description = descriptions?.[String(choice)];
      return {
        value: JSON.stringify(choice),
        label: choiceText(translate, option, { choice }),
        ...(description === undefined ? {} : { description: translate(description) }),
        ...(descriptions !== undefined && choice === fallback ? { hint: translate('config.choice.default') } : {}),
      };
    }),
  ];
  const value = shown === undefined ? UNSET : JSON.stringify(shown);
  return (
    <Dropdown<string>
      ariaLabel={optionLabel(translate, option)}
      className="settings-dropdown"
      value={value}
      options={options}
      optionLayout={descriptions === undefined ? 'line' : 'stacked'}
      disabled={disabled}
      onChange={(next) => {
        if (next !== value) {
          propose([{ id: option.id, value: choices.find((each) => JSON.stringify(each) === next) }]);
        }
      }}
    />
  );
}

/** A typed value as the option takes it: a number for a number option, else the text itself. */
function typedInput(option: ConfigOption, text: string): unknown {
  if (option.type.kind === 'number') {
    return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : text;
  }
  return text;
}

function parsedOrUndefined(option: ConfigOption, input: unknown): ConfigLiteral | undefined {
  try {
    return parseOptionValue(option, input);
  } catch {
    return undefined;
  }
}

/** One line of text or a number: committed on Enter or on leaving the field; emptied, the option goes. */
export function TextControl({ option, view, disabled, propose }: ControlProps) {
  const translate = useTranslate();
  const value = currentValue(view);
  const current = value === undefined ? '' : typeof value === 'string' ? value : literalText(value);
  const [draft, setDraft] = useState(current);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setDraft(current);
    setInvalid(false);
  }, [current]);
  const label = optionLabel(translate, option);
  const commit = (): void => {
    const text = draft.trim();
    if (text === current) {
      setDraft(current);
      return;
    }
    if (text === '') {
      propose([{ id: option.id, value: undefined }]);
      return;
    }
    const next = parsedOrUndefined(option, typedInput(option, text));
    if (next === undefined) {
      setInvalid(true);
      reportErrorToast(translate('config.invalid', { option: label }));
      return;
    }
    setInvalid(false);
    propose([{ id: option.id, value: next }]);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      setDraft(current);
      setInvalid(false);
    }
  };
  return (
    <input
      type="text"
      inputMode={option.type.kind === 'number' ? 'numeric' : undefined}
      className="settings-input"
      value={draft}
      disabled={disabled}
      aria-invalid={invalid}
      aria-label={label}
      placeholder={placeholderText(translate, option)}
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        setInvalid(false);
      }}
      onBlur={commit}
      onKeyDown={keys}
    />
  );
}

/** A text with values to pick from (a theme, a position), and a row to type another. */
export function SuggestedTextControl({ option, view, disabled, propose, suggestions }: ControlProps & { readonly suggestions: readonly string[] }) {
  const translate = useTranslate();
  const written = currentValue(view);
  // The value in effect, as in ChoiceControl: what is written, else Astro's default when it is one of the values.
  const fallback = typeof option.fallback === 'string' && suggestions.includes(option.fallback) ? option.fallback : undefined;
  const current = typeof written === 'string' ? written : fallback;
  const values = current === undefined || suggestions.includes(current) ? suggestions : [current, ...suggestions];
  const value = current ?? UNSET;
  return (
    <Dropdown<string>
      ariaLabel={optionLabel(translate, option)}
      className="settings-dropdown"
      value={value}
      options={[
        ...(current === undefined ? [{ value: UNSET, label: fallbackText(translate, option) }] : []),
        ...values.map((each) => ({ value: each, label: each })),
      ]}
      disabled={disabled}
      searchable
      createRow={{
        label: translate('config.other'),
        placeholder: translate('config.otherPlaceholder'),
        validate: (text) => {
          try {
            parseTextValue(option.formats.value, text.trim());
            return undefined;
          } catch {
            return translate('config.invalid', { option: optionLabel(translate, option) });
          }
        },
        onCreate: (text) => text.trim(),
      }}
      onChange={(next) => {
        if (next !== value) {
          propose([{ id: option.id, value: next === UNSET ? undefined : next }]);
        }
      }}
    />
  );
}
