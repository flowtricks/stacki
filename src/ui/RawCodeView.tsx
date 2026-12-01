// A rich text field's content as its own code, highlighted and editable: what a
// field's `{}` and a Markdown body's source view show. Every edit is written as
// typed, and opening the view writes nothing. The editor shows the bytes as they
// are, with no tab view of the indentation, and a file with Windows line endings
// keeps them, which CodeMirror's own document would not.
import { useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { assert } from '../../shared/core/assert';
import CodeEditor from './CodeEditor';
import './richText.css';

// Prose is long lines, so they wrap.
const WRAPPED = [EditorView.lineWrapping];

/** Whether every line break of the text is a Windows one, and there is at least one. */
export function usesWindowsLineEndings(text: string): boolean {
  return text.includes('\r\n') && !/(^|[^\r])\n/.test(text);
}

/** The editor's text, which breaks lines with `\n`, in the line endings the content was opened with. */
export function withLineEndings(text: string, options: { readonly windows: boolean }): string {
  assert(!text.includes('\r\n'), 'The editor breaks lines with a newline alone');
  return options.windows ? text.replaceAll('\n', '\r\n') : text;
}

export default function RawCodeView(props: {
  readonly value: string;
  readonly language: 'markdown' | 'html' | 'json';
  readonly className?: string | undefined;
  readonly onChange: (value: string) => void;
}) {
  // Kept from when the view opened: deleting every line break must not forget them.
  const windows = useRef(usesWindowsLineEndings(props.value));
  return (
    <div className={props.className ?? 'html-source rich-raw-code'}>
      <CodeEditor
        value={props.value.replaceAll('\r\n', '\n')}
        language={props.language}
        indentation="spaces"
        extensions={WRAPPED}
        onChange={(text: string) => props.onChange(withLineEndings(text, { windows: windows.current }))}
      />
    </div>
  );
}
