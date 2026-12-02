// A CMS source step as one entry in the app's undo history. The host keeps the step and the panel only its token
// (electron/content/sources/sourceSteps.ts): undo and redo ask the host to write the step backwards or forwards, which
// it refuses, in words, when a file changed since. A host without an app history (Studio's CMS for now) passes no
// recorder, and the step is still written, only not undoable from here.
import { createContext, useContext } from 'react';
import type { MessageKey } from '../../../../shared/properties/i18n/messageRef';
import type { DescribedTranslator, Translator } from '../../../lib/i18n/localeContext';
import { revertSourceStep } from '../../../ipc/remoteSource';

/** One undo history entry, as the app's history takes it. */
export interface SourceUndoCommand {
  readonly label: string;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

export type RecordSourceUndo = (command: SourceUndoCommand) => void;

/** The app's undo history, for the CMS views a host draws; undefined where the host keeps none. */
export const SourceUndoContext = createContext<RecordSourceUndo | undefined>(undefined);

export function useSourceUndo(): RecordSourceUndo | undefined {
  return useContext(SourceUndoContext);
}

/** Records a written step; `after` re-reads what the step changed once undo or redo has written it. */
export function recordSourceStep(
  record: RecordSourceUndo | undefined,
  step: {
    readonly projectPath: string;
    readonly token: string;
    readonly label: MessageKey;
    readonly translate: Translator;
    readonly translateDescribed: DescribedTranslator;
    readonly after: () => void;
  },
): void {
  if (record === undefined) {
    return;
  }
  const replay = (direction: 'undo' | 'redo') => async () => {
    const result = await revertSourceStep(step.projectPath, step.token, direction);
    step.after();
    if (!result.ok) {
      // The history shows a failed step's words as its toast.
      throw new Error(step.translateDescribed(result));
    }
  };
  record({ label: step.translate(step.label), undo: replay('undo'), redo: replay('redo') });
}
