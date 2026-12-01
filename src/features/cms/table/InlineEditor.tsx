// Typing into a cell. The text is read by the column's parser on Enter, on Tab
// and when focus leaves; a value the parser refuses is said in a toast and the
// cell keeps what it held, so a typo never reaches the file. Escape puts the
// value back without saving.
import { useEffect, useRef, useState } from 'react';
import type { CellEdit } from './tableTypes';

export type InlineFinish = { readonly kind: 'save'; readonly text: string; readonly then: 'down' | 'next' | 'previous' | 'stay' } | { readonly kind: 'cancel' };

export function InlineEditor(props: {
  readonly initial: string;
  readonly edit: Extract<CellEdit, 'text' | 'number'>;
  readonly label: string;
  readonly onFinish: (finish: InlineFinish) => void;
}) {
  const [text, setText] = useState(props.initial);
  const input = useRef<HTMLInputElement>(null);
  // Finished once: a blur that follows Enter (the input unmounting) must not save again.
  const done = useRef(false);
  const finish = (result: InlineFinish) => {
    if (done.current) {
      return;
    }
    done.current = true;
    props.onFinish(result);
  };
  useEffect(() => {
    const element = input.current;
    if (element !== null) {
      element.focus();
      // The caret goes to the end, after a typed first character or the value kept.
      element.setSelectionRange(element.value.length, element.value.length);
    }
  }, []);
  return (
    <input
      ref={input}
      className="cms-table-input"
      value={text}
      aria-label={props.label}
      inputMode={props.edit === 'number' ? 'decimal' : 'text'}
      spellCheck={props.edit === 'text'}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => finish({ kind: 'save', text, then: 'stay' })}
      onKeyDown={(event) => {
        // The grid's own keys must not see keys meant for the text.
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          finish({ kind: 'save', text, then: event.shiftKey ? 'stay' : 'down' });
        } else if (event.key === 'Tab') {
          event.preventDefault();
          finish({ kind: 'save', text, then: event.shiftKey ? 'previous' : 'next' });
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish({ kind: 'cancel' });
        }
      }}
      onCopy={(event) => event.stopPropagation()}
      onPaste={(event) => event.stopPropagation()}
    />
  );
}
