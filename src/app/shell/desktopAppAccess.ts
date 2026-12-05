// Desktop's project files and sign-ins for apps (src/features/apps/appAccessRpc.ts):
// both run in the main process (electron/handlers/appAccessHandlers.ts). A file
// change lands as one undo step in the editor's history, the same history ⌘Z
// walks for a click: undo puts back the states the change found, redo the
// states it left, through the same channel as the person's own step, so it is
// not counted against the app's write budget. A change too large to hold
// (APP_FILE_LIMITS.undoSnapshotCharsMax) is made without a step, and the
// editor says so. An app's `history.step` (src/features/apps/appSteps.ts) is
// recorded the same way, as one command, and a burst of steps with one merge
// key folds into one under the editor's burst rule (recordCommand, editSteps.ts).
import type React from 'react';
import { assert } from '../../../shared/core/assert';
import { APP_FILE_LIMITS, type AppFileChange, type AppFileState } from '../../../shared/properties/appFiles';
import type { AppHostAuth, AppHostFiles, AppHostNet } from '../../features/apps/appAccessRpc';
import {
  connectAppAuth,
  disconnectAppAuth,
  onAppAuthChanged,
  readAppAccessToken,
  readAppAuthStatus,
  runAppFileCall,
  runAppNetFetch,
} from '../../ipc/appAccessBridge';
import type { ShellView } from '../App';
import type { UndoCommand } from '../appTypes';
import { foldAppSteps, type AppHostStep } from '../../features/apps/appSteps';
import type { Translator } from '../../lib/i18n/localeContext';

export function desktopAppFiles(appRef: React.MutableRefObject<ShellView>, translateRef: React.MutableRefObject<Translator>): AppHostFiles {
  const projectPath = () => appRef.current.project.path;
  return {
    run: async (appId, operation, undo) => {
      const answer = await runAppFileCall(projectPath(), appId, operation);
      if (!answer.ok || answer.value.kind !== 'changed') {
        return answer;
      }
      if (undo.kind === 'none') {
        return answer; // A read, a change inside an app's step (the step records it), or an undo itself.
      }
      const label = undo.label;
      const change = answer.value.change;
      if (change.paths.length === 0) {
        return answer;
      }
      if (snapshotChars(change) > APP_FILE_LIMITS.undoSnapshotCharsMax) {
        appRef.current.showToast(translateRef.current('shell.apps.tooLargeToUndo', { label }), 'info');
        return answer;
      }
      const restore = (states: readonly AppFileState[]) => async (): Promise<void> => {
        const restored = await runAppFileCall(projectPath(), appId, { kind: 'restore', states });
        if (!restored.ok) {
          throw new Error(restored.message);
        }
      };
      appRef.current.pushCommand({ label, undo: restore(change.before), redo: restore(change.after) });
      return answer;
    },
  };
}

/** Records an app's finished `history.step` as one command in the editor's history. */
export function desktopAppStepRecorder(
  appRef: React.MutableRefObject<ShellView>,
  translateRef: React.MutableRefObject<Translator>,
): (step: AppHostStep) => void {
  return (step) => {
    if (step.snapshotChars <= APP_FILE_LIMITS.undoSnapshotCharsMax) {
      appRef.current.pushCommand(stepCommand(step));
    } else {
      appRef.current.showToast(translateRef.current('shell.apps.tooLargeToUndo', { label: step.label }), 'info');
    }
  };
}

// The command for one step: when the burst rule folds it into the step before, the two become one
// step (foldAppSteps), unless they cannot be one: another app's, too many paths, or too large to hold.
function stepCommand(step: AppHostStep): Omit<UndoCommand, 'kind'> {
  return {
    label: step.label,
    coalesceKey: step.mergeKey,
    undo: step.undo,
    redo: step.redo,
    fold: (earlier) => {
      const folded = foldAppSteps(step, earlier.undo);
      if (folded === undefined) {
        return undefined;
      }
      return folded.snapshotChars <= APP_FILE_LIMITS.undoSnapshotCharsMax ? { label: folded.label, undo: folded.undo, redo: folded.redo } : undefined;
    },
  };
}

export function desktopAppNet(appRef: React.MutableRefObject<ShellView>): AppHostNet {
  return { fetch: (appId, request) => runAppNetFetch(appRef.current.project.path, appId, request) };
}

export function desktopAppAuth(appRef: React.MutableRefObject<ShellView>): AppHostAuth {
  const projectPath = () => appRef.current.project.path;
  return {
    connect: (appId, provider) => connectAppAuth(projectPath(), appId, provider),
    token: (appId, provider) => readAppAccessToken(projectPath(), appId, provider),
    disconnect: (appId, provider) => disconnectAppAuth(projectPath(), appId, provider),
    status: (appId) => readAppAuthStatus(projectPath(), appId),
    watch: (listener) => onAppAuthChanged(listener),
  };
}

// The characters an undo step would hold: every before and after file's base64.
function snapshotChars(change: AppFileChange): number {
  let chars = 0;
  for (const state of [...change.before, ...change.after]) {
    if (state.kind === 'file') {
      chars += state.base64.length;
    }
  }
  assert(chars >= 0, 'A snapshot has a size');
  assert(change.before.length === change.after.length, 'A change records each path before and after');
  return chars;
}
