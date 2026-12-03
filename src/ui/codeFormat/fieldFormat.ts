// Format (Shift+Alt+F) for the small code fields that are not a CodeEditor: the Style panel's CSS area and the canvas's
// expression popups (docs/formatting.md, "The shared service"). The field's own text is formatted as a fragment by the
// same service every surface calls, and applied as one undoable edit of the lines that changed; the field turns the
// edit into its source as it does any typing.
import { useMemo, useRef } from 'react';
import { Transaction, type Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { FormatFragment } from '../../../shared/properties/formatting/formatFragment';
import type { Translator } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportActionToast } from '../errorNotices';
import { formatKeymap } from './editorFormat';
import { formatEditChanges } from './formatEdit';
import { formatBlockerOf, formatCode, snippetTarget } from './formatCode';
import { formatErrorText, formatterLabelOf } from './formatMessages';
import { reportFormatBlocker } from './astroSupport';
import { projectFormattingOf, useCodeFormatProject, useProjectFormatting } from './projectFormatting';

/** Which fragment the field's text is now, or undefined when this field does not format (read-only, locked edges). */
export type FieldFragmentOf = (text: string) => FormatFragment | undefined;

interface FieldFormatContext {
  readonly translate: Translator;
  readonly projectPath: string | undefined;
  readonly fragmentOf: FieldFragmentOf;
}

/** The keymap a field adds; made once per field, reading the newest project and words when the key is pressed. */
export function useFieldFormat(fragmentOf: FieldFragmentOf): Extension {
  const translate = useTranslate();
  const projectPath = useCodeFormatProject();
  useProjectFormatting(projectPath);
  const latest = useRef<FieldFormatContext>({ translate, projectPath, fragmentOf });
  latest.current = { translate, projectPath, fragmentOf };
  return useMemo(() => formatKeymap((view) => void formatField(view, latest.current)), []);
}

async function formatField(view: EditorView, context: FieldFormatContext): Promise<void> {
  const before = view.state.doc.toString();
  const fragment = context.fragmentOf(before);
  if (fragment === undefined) {
    return;
  }
  const target = { ...snippetTarget(fragment === 'expression' || fragment === 'script' ? 'typescript' : 'css'), fragment };
  const state = projectFormattingOf(context.projectPath);
  const blocker = formatBlockerOf(state, target);
  if (blocker !== undefined) {
    // A field is a CSS or script fragment, never an .astro file, so no fix needs a retry here.
    reportFormatBlocker(blocker, context.projectPath, context.translate, () => undefined);
    return;
  }
  if (context.projectPath === undefined) {
    return;
  }
  const formatted = await formatCode({ projectPath: context.projectPath, ...target, text: before });
  if (!formatted.ok) {
    const label = formatterLabelOf(state.kind === 'ready' ? state.info : undefined);
    reportActionToast(formatErrorText(context.translate, formatted.error, label), 'error', [], { key: 'code-format' });
    return;
  }
  // Typing while the formatter ran wins: its answer is for text that is no longer there.
  if (view.state.doc.toString() !== before || formatted.value === before) {
    return;
  }
  view.dispatch({ changes: [...formatEditChanges(before, formatted.value)], annotations: Transaction.userEvent.of('input.format') });
}
