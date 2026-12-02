// A field that adds one value: Enter or the button. A value the parser refuses stays in the field and a toast
// says what is expected; nothing is sent.
import { useState } from 'react';
import { reportErrorToast } from '../errorNotices';

export interface SeoAddFieldProps {
  readonly label: string;
  readonly placeholder: string;
  readonly buttonLabel: string;
  /** What a refused value is told. */
  readonly invalid: string;
  /** Throws for a value that cannot be added. */
  readonly parse: (value: string) => string;
  readonly onAdd: (value: string) => void;
}

export function parsedOrToast(value: string, invalid: string, parse: (value: string) => string): string | undefined {
  try {
    return parse(value);
  } catch {
    reportErrorToast(invalid);
    return undefined;
  }
}

export function SeoAddField({ label, placeholder, buttonLabel, invalid, parse, onAdd }: SeoAddFieldProps) {
  const [value, setValue] = useState('');
  return (
    <form
      className="seo-add"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = parsedOrToast(value, invalid, parse);
        if (parsed !== undefined) {
          onAdd(parsed);
          setValue('');
        }
      }}
    >
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="submit" className="seo-button" disabled={value.trim().length === 0}>
        {buttonLabel}
      </button>
    </form>
  );
}

/** A field showing a stored value, saved on Enter or on leaving it; Escape puts the stored value back. */
export function SeoCommitField(props: {
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly invalid: string;
  readonly parse: (value: string) => string;
  readonly onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<{ readonly from: string; readonly text: string } | undefined>(undefined);
  const text = draft?.from === props.value ? draft.text : props.value;
  const commit = (): void => {
    if (text === props.value) {
      setDraft(undefined);
      return;
    }
    const parsed = parsedOrToast(text, props.invalid, props.parse);
    setDraft(undefined);
    if (parsed !== undefined && parsed !== props.value) {
      props.onCommit(parsed);
    }
  };
  return (
    <input
      type="text"
      className="seo-commit"
      value={text}
      placeholder={props.placeholder}
      aria-label={props.label}
      disabled={props.disabled}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setDraft({ from: props.value, text: event.target.value })}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape' && draft !== undefined) {
          event.stopPropagation();
          setDraft(undefined);
        }
      }}
    />
  );
}
