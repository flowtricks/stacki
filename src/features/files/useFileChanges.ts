// The change markers' bridge for one editor (fileChangeMarkers.ts), handed the file's committed text in that editor's
// own terms. The Files tab's text editor uses it, and so does the Code panel's editor (app/shell/AppShell.tsx CodeTab),
// wherever it is shown. The text is read when the editor mounts, when its file changes, and whenever git's answer for
// the project changes (a commit, a switch, a save), so the markers compare with the commit that is HEAD now. A read
// that fails shows no markers rather than old ones.
import { useEffect, useState } from 'react';
import type { ExplorerPath } from '../../../shared/ipc/fileExplorer';
import { codeViewOf, type CodeEditorIndentation } from '../../ui/CodeEditor';
import { createFileChangeBridge, type FileChangeBridge } from './fileChangeMarkers';
import { readCommittedText } from './filesBridge';
import { useFilesView } from './filesState';

/**
 * One bridge per mounted editor. `path` may change under the same editor (the Code panel keeps its editor from page to
 * page) or be undefined (no file of the project open): the committed text held for the old file is dropped first, so a
 * file is never compared with another file's commit.
 */
export function useFileChanges(
  projectPath: string,
  path: ExplorerPath | undefined,
  shown: { readonly language: string; readonly indentation: CodeEditorIndentation | undefined },
): FileChangeBridge {
  const [bridge] = useState(createFileChangeBridge);
  const gitAnswer = useFilesView(projectPath).git.answer;
  const { language, indentation } = shown;
  // Runs its cleanup only when the file changes (or the editor goes), not on every git answer: a re-read of the same
  // file keeps its markers on screen until the new answer replaces them.
  useEffect(() => () => bridge.setCommitted(undefined), [bridge, projectPath, path]);
  useEffect(() => {
    if (path === undefined) {
      return undefined;
    }
    let active = true;
    readCommittedText(projectPath, path).then(
      (committed) => {
        if (active) {
          bridge.setCommitted(committed.kind === 'text' ? codeViewOf(committed.text, language, indentation).text : undefined);
        }
      },
      () => {
        if (active) {
          bridge.setCommitted(undefined);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [bridge, projectPath, path, gitAnswer, language, indentation]);
  return bridge;
}
