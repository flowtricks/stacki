// The box a text prop's words are typed in: one line for a short value, a box that wraps and grows with its text for a
// long one or for a prop whose name says it holds prose (`description`, `textFirst`).
//
// The two are different elements, so changing from one to the other drops the caret. The choice is made again only for
// a value that did not come from this box (another element selected, an undo), never in the middle of typing.

import { useRef } from 'react';
import AutoTextarea from '../../ui/AutoTextarea';

export interface WordsFieldProps {
  readonly name: string;
  /** Undefined for a bare attribute, which has no written text. */
  readonly text: string | undefined;
  readonly placeholder: string;
  /** `line` for a format that is a single line (an address), `box` for one that is prose; `auto` lets the value and the name say. */
  readonly layout: 'line' | 'box' | 'auto';
  readonly inputType: 'text' | 'email' | 'tel';
  readonly onChange: (text: string) => void;
}

// Past this many characters a value no longer fits a sidebar field's one line.
const LINE_CHARS_MAX = 48;
const PROSE_NAME = /text|description|content|body|paragraph/i;

export default function WordsField({ name, text, placeholder, layout, inputType, onChange }: WordsFieldProps) {
  const typed = useRef<{ readonly text: string; readonly grows: boolean } | undefined>(undefined);
  const own = typed.current !== undefined && typed.current.text === text ? typed.current : undefined;
  const grows = layout === 'box' || (layout === 'auto' && (own?.grows ?? holdsProse(name, text)));
  const type = (next: string): void => {
    typed.current = { text: next, grows };
    onChange(next);
  };
  return grows ? (
    <AutoTextarea value={text} placeholder={placeholder} onChange={(event) => type(event.target.value)} />
  ) : (
    <input type={inputType} value={text} placeholder={placeholder} onChange={(event) => type(event.target.value)} />
  );
}

function holdsProse(name: string, text: string | undefined): boolean {
  return (text ?? '').length > LINE_CHARS_MAX || PROSE_NAME.test(name);
}
