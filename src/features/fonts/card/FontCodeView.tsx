// A font's `{}` view: its entry in astro.config, exactly as written, in the app's highlighted editor. When the
// person may change fonts the code is editable; "Review changes" sends the edited entry to the host, which
// writes it only when it reads back as a plain entry of the same font (same CSS variable, every other entry as
// it was), as one undo step. Anything else is refused with a toast and the text stays as typed. Without the
// right to change, or for an entry too long to show, it is read-only.
import { useState } from 'react';
import { EditorView } from '@codemirror/view';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeBlock } from '../../../ui/CodeBlock';
import CodeEditor from '../../../ui/CodeEditor';
import type { CardContext, Family } from './cardContext';

const WRAP = [EditorView.lineWrapping];

export function FontCodeView({
  context,
  family,
  onDirtyChange,
}: {
  readonly context: CardContext;
  readonly family: Family;
  readonly onDirtyChange: (dirty: boolean) => void;
}) {
  const translate = useTranslate();
  const code = family.code;
  // The draft remembers the code it started from: a new description (after a write) starts a new draft.
  const [draft, setDraft] = useState<{ readonly from: string; readonly text: string } | undefined>(undefined);
  if (code === undefined) {
    return (
      <div className="fonts-code" data-code-view="unavailable">
        <span className="seo-muted">{translate('fonts.code.tooLong')}</span>
      </div>
    );
  }
  const mine = draft !== undefined && draft.from === code ? draft : undefined;
  const text = mine?.text ?? code;
  const dirty = mine !== undefined && mine.text !== code;
  const label = translate('fonts.code.label', { family: family.name });
  if (!context.canChange) {
    return (
      <div className="fonts-code" data-code-view="read">
        <CodeBlock text={code} language="javascript" className="fonts-code-block" label={label} />
      </div>
    );
  }
  return (
    <div className="fonts-code" data-code-view="edit">
      <div className="fonts-code-editor" aria-label={label}>
        <CodeEditor
          language="javascript"
          indentation="spaces"
          value={text}
          extensions={WRAP}
          onChange={(next: string) => {
            setDraft({ from: code, text: next });
            onDirtyChange(next !== code);
          }}
        />
      </div>
      <div className="fonts-code-actions">
        <button
          type="button"
          className="ghost"
          disabled={!dirty}
          onClick={() => {
            setDraft(undefined);
            onDirtyChange(false);
          }}
        >
          {translate('fonts.code.revert')}
        </button>
        <button
          type="button"
          disabled={!dirty}
          data-action="review-code"
          onClick={() =>
            context.act({
              kind: 'review',
              title: translate('fonts.change.codeTitle', { family: family.name }),
              deleteSwitch: false,
              state: context.state,
              changeOf: (current) => ({ kind: 'entry-code', revision: current.revision, cssVariable: family.cssVariable, code: text }),
            })
          }
        >
          {translate('fonts.addDialog.review')}
        </button>
      </div>
    </div>
  );
}
