// Format for a code editor, with the project's own formatter (shared/ipc/codeIntel.ts, `code:format`). The Files editor
// and the Code panel share it: each passes its editor's handle and how to read the text it holds. The formatted text
// goes in through the editor, as one edit that can be undone, and only if nothing was typed while the formatter ran:
// that typing is newer than the text the formatter saw.
import { useCallback, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { CodeFormatReply } from '../../shared/ipc/codeIntel';
import type { ExplorerPath } from '../../shared/ipc/fileExplorer';
import { formatFileText } from '../ipc/codeFormatBridge';
import { cleanError } from '../lib/cleanError';
import { useTranslate } from '../lib/i18n/useTranslate';
import type { CodeEditorHandle } from './CodeEditor';
import { reportAstroSupportNeeded } from './codeFormat/astroSupport';
import { formatterChoiceNotice } from './codeFormat/formatterNotices';

type Translate = ReturnType<typeof useTranslate>;

/** By hand, every answer is said; on save, only a failure is, and the save goes on as written. */
export type CodeFormatMode = 'manual' | 'save';

export type CodeFormatNoticeKind = 'info' | 'warning' | 'error';

export interface CodeFormatTarget {
  readonly projectPath: string;
  readonly path: ExplorerPath;
  /** The file's name, as notices name it. */
  readonly name: string;
  /** The text the editor holds now, or undefined while it holds none. */
  readonly readText: () => string | undefined;
  readonly handle: MutableRefObject<CodeEditorHandle | undefined>;
  readonly notify: (message: string, kind: CodeFormatNoticeKind) => void;
}

/** Undefined target: nothing to format (a page outside the project), and `run` does nothing. */
export function useCodeFormat(target: CodeFormatTarget | undefined): { readonly run: (mode: CodeFormatMode) => Promise<void>; readonly busy: boolean } {
  const translate = useTranslate();
  const [busy, setBusy] = useState(false);
  // Read when a run starts and when it answers, so a run always sees the editor's latest text and file.
  const latest = useRef(target);
  latest.current = target;
  // The fix an .astro toast offers formats again afterwards, through the newest run.
  const again = useRef<() => void>(() => undefined);
  const run = useCallback(
    async (mode: CodeFormatMode): Promise<void> => {
      const asking = latest.current;
      const asked = asking?.readText();
      if (asking === undefined || asked === undefined) {
        return;
      }
      setBusy(true);
      let reply: CodeFormatReply;
      try {
        reply = await formatFileText(asking.projectPath, asking.path, asked);
      } catch (error: unknown) {
        reply = { kind: 'failed', message: cleanError(error) };
      } finally {
        setBusy(false);
      }
      // The answer is for the file it was asked about; another file open by now has newer text of its own.
      const answering = latest.current;
      if (answering === undefined || answering.path !== asking.path) {
        return;
      }
      const { readText, handle, name, notify } = answering;
      if (reply.kind === 'formatted') {
        if (readText() === asked) {
          handle.current?.applyFormatted(reply.text);
        }
        return;
      }
      if (reply.kind === 'needs-astro-plugin') {
        // Prettier reads .astro only through its plugin: the toast offers to add it (docs/formatting.md, "Astro files").
        if (mode === 'manual') {
          reportAstroSupportNeeded(answering.projectPath, translate, again.current);
        }
        return;
      }
      const notice = formatNotice(reply, name, translate);
      if (mode === 'manual') {
        notify(notice.message, notice.kind);
      } else if (notice.kind === 'error') {
        notify(translate('workspace.files.editor.format.savedAsWritten', { reason: notice.message }), 'warning');
      }
    },
    [translate],
  );
  again.current = () => void run('manual');
  return useMemo(() => ({ run, busy }), [run, busy]);
}

/** The shortcut as the platform writes it: Shift+Option+F on a Mac, as in VS Code. */
export function formatShortcutLabel(platform: string): string {
  return platform === 'darwin' ? '⇧⌥F' : 'Shift+Alt+F';
}

/** What a format that wrote nothing says, and how loudly: a failure is an error, the rest are plain facts. */
export function formatNotice(
  reply: Exclude<CodeFormatReply, { readonly kind: 'formatted' | 'needs-astro-plugin' }>,
  name: string,
  translate: Translate,
): { readonly message: string; readonly kind: CodeFormatNoticeKind } {
  switch (reply.kind) {
    case 'unchanged':
      return { message: translate('workspace.files.editor.format.unchanged'), kind: 'info' };
    case 'no-prettier':
      return { message: translate('workspace.files.editor.format.noPrettier'), kind: 'info' };
    case 'ignored':
      return { message: translate('workspace.files.editor.format.ignored', { name }), kind: 'info' };
    case 'unsupported':
      return { message: translate('workspace.files.editor.format.unsupported'), kind: 'warning' };
    case 'syntax':
      return {
        message:
          reply.line === undefined
            ? translate('workspace.files.editor.format.syntaxNoLine', { name })
            : translate('workspace.files.editor.format.syntax', { name, line: reply.line }),
        kind: 'error',
      };
    case 'failed':
      return { message: translate('workspace.files.editor.format.failed', { name, message: reply.message }), kind: 'error' };
    case 'off':
    case 'not-installed':
    case 'other-formatter':
      return { message: formatterChoiceNotice(reply, translate), kind: 'info' };
    default: {
      const exhaustive: never = reply;
      return exhaustive;
    }
  }
}
