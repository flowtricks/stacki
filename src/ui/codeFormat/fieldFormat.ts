// Format (Shift+Alt+F) for the code that is not a whole file in the Files editor or the Code panel: the Style panel's CSS
// area, the canvas's expression popups, and the code windows (a page's frontmatter, script or style, or a whole file)
// (docs/formatting.md). It builds on the Files editor's Format (useCodeFormat.ts, `code:format`, by Sylvain Druaux):
// the same channel and formatter, the same notices, the same one-edit line diff (lineChanges). A piece of a file is
// wrapped so the formatter sees a whole file of its language and unwrapped after (formatFragment.ts).
import { useMemo, useRef } from 'react';
import { Prec, Transaction, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { CodeFormatReply } from '../../../shared/ipc/codeIntel';
import { parseExplorerPath } from '../../../shared/ipc/fileExplorer';
import { unwrapFragment, wrapFragment, type FormatFragment } from '../../../shared/properties/formatting/formatFragment';
import { formatFileText } from '../../ipc/codeFormatBridge';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { lineChanges } from '../../lib/lineDiff';
import { reportActionToast } from '../errorNotices';
import { formatNotice } from '../useCodeFormat';
import { reportAstroSupportNeeded } from './astroSupport';
import { useCodeFormatProject } from './projectFormatting';

/** What a field's text formats as: the project file it stands for and which part of a file it is. */
export interface FieldFormatTarget {
  /** Project-relative, `/`-separated. */
  readonly path: string;
  readonly fragment: FormatFragment;
}

/** The target for the field's text now, or undefined when this field does not format (read-only, locked edges). */
export type FieldTargetOf = (text: string) => FieldFormatTarget | undefined;

/** A piece of code no file names: a snippet of its language in the project root, so the project's config applies. */
export function snippetTarget(fragment: FormatFragment, language: 'css' | 'typescript' | 'astro'): FieldFormatTarget {
  return { path: `snippet.${language === 'typescript' ? 'ts' : language}`, fragment };
}

interface FieldContext {
  readonly translate: Translator;
  readonly projectPath: string | undefined;
  readonly targetOf: FieldTargetOf;
}

/** The binding a field adds; made once per field, reading the newest project and words when the key is pressed. */
export function useFieldFormat(targetOf: FieldTargetOf): Extension {
  const translate = useTranslate();
  const projectPath = useCodeFormatProject();
  const latest = useRef<FieldContext>({ translate, projectPath, targetOf });
  latest.current = { translate, projectPath, targetOf };
  return useMemo(
    () =>
      Prec.high(
        EditorView.domEventHandlers({
          keydown: (event, view) => {
            if (!isFormatChord(event)) {
              return false;
            }
            event.preventDefault();
            void formatField(view, latest.current);
            return true;
          },
        }),
      ),
    [],
  );
}

/** Shift+Option+F (Shift+Alt+F) on the key where F sits, as the Files editor reads it (CodeEditor.tsx). */
export function isFormatChord(event: Pick<KeyboardEvent, 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>): boolean {
  if (event.code !== 'KeyF') {
    return false;
  }
  if (event.ctrlKey || event.metaKey) {
    return false;
  }
  return event.shiftKey && event.altKey;
}

async function formatField(view: EditorView, context: FieldContext): Promise<void> {
  const before = view.state.doc.toString();
  const target = context.targetOf(before);
  if (target === undefined || context.projectPath === undefined) {
    return;
  }
  const wrapped = wrapFragment(target.fragment, target.path, before);
  let reply: CodeFormatReply;
  try {
    reply = await formatFileText(context.projectPath, parseExplorerPath(wrapped.path), wrapped.text);
  } catch (error: unknown) {
    reply = { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
  const name = wrapped.path.slice(wrapped.path.lastIndexOf('/') + 1);
  if (reply.kind === 'needs-astro-plugin') {
    // A press again formats once the fix is in: the fix's own toast says so.
    reportAstroSupportNeeded(context.projectPath, context.translate, () => undefined);
    return;
  }
  if (reply.kind !== 'formatted') {
    const notice = formatNotice(reply, name, context.translate);
    reportActionToast(notice.message, notice.kind, [], { key: 'code-format' });
    return;
  }
  const unwrapped = unwrapFragment(target.fragment, before, reply.text);
  // Typing while the formatter ran wins: its answer is for text that is no longer there.
  if (!unwrapped.ok || view.state.doc.toString() !== before || unwrapped.value === before) {
    return;
  }
  view.dispatch({ changes: [...lineChanges(before, unwrapped.value)], annotations: Transaction.userEvent.of('input.format') });
}
