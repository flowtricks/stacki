// "Add custom": a quiet button that turns into a four-letter tag field in place. Enter adds the tag when it is a
// valid tag not already listed; Escape or leaving the field puts the button back. A refused tag says why in the
// field's tip, never in a paragraph. Used for custom variable axes and for OpenType tags without a friendly name.
import { useState } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { PlusIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';

/** An OpenType tag is four characters. */
const TAG_CHARS = 4;

export function CustomTagAdder({
  label,
  taken,
  disabled,
  valid,
  onAdd,
}: {
  readonly label: string;
  readonly taken: readonly string[];
  readonly disabled: boolean;
  readonly valid: (tag: string) => boolean;
  readonly onAdd: (tag: string) => void;
}) {
  const translate = useTranslate();
  const [typing, setTyping] = useState<string | undefined>(undefined);
  if (typing === undefined) {
    return (
      <button type="button" className="fonts-suggestion is-custom" disabled={disabled} data-add-custom="" onClick={() => setTyping('')}>
        <PlusIcon size={10} />
        {label}
      </button>
    );
  }
  const problem =
    typing.length === 0
      ? undefined
      : !valid(typing)
        ? translate('fonts.advanced.tagProblem')
        : taken.includes(typing)
          ? translate('fonts.advanced.problem.duplicate')
          : undefined;
  return (
    <TipAnchor text={problem ?? translate('fonts.advanced.tagHelp')}>
      <input
        type="text"
        className="fonts-tag-input fonts-mono"
        value={typing}
        maxLength={TAG_CHARS}
        spellCheck={false}
        autoFocus
        aria-label={label}
        aria-invalid={problem !== undefined}
        data-custom-tag=""
        onChange={(event) => setTyping(event.target.value)}
        onBlur={() => setTyping(undefined)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            if (typing.length > 0 && problem === undefined) {
              onAdd(typing);
              setTyping(undefined);
            }
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setTyping(undefined);
          }
        }}
      />
    </TipAnchor>
  );
}
