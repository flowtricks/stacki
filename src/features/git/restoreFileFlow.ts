// The two ways one file goes back to an earlier version, the same on Desktop and in Studio: "Discard changes" in the
// Git panel's list of changes (back to the last commit) and "Put it back" from a commit's files in the history (back to
// that commit). Each asks once, in the app's own dialog, then puts the file back and says so.
//
// Why one flow for both hosts: the question, the wording and the failure toasts are what a person learns, so they must
// not differ between Desktop and Studio. What differs is how the file is written (Desktop's checkout, Studio's rooms)
// and that is the host's transport behind `restoreGitFile`, not this module's business.
import type { Translator } from '../../lib/i18n/localeContext';
import { cleanErrorKeepingReference } from '../../lib/cleanError';
import { translateErrorText, translateFailure, translateReference } from '../../lib/i18n/translateErrorText';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { restoreGitFile } from './gitChipBridge';

/** What a host gives the flow. */
export interface RestoreFileHost {
  readonly projectPath: string;
  readonly translate: Translator;
  readonly showToast: (message: string, kind: 'success' | 'error') => void;
  /** Settles what the person typed and has not saved yet, so the restore never races their pending edit. Optional: Desktop writes files at once. */
  readonly prepare?: (() => Promise<unknown>) | undefined;
  /** Reads git and the files again once one has been put back, so every panel shows the new state. */
  readonly refresh: () => Promise<unknown>;
}

/** The revision of the last commit, which Discard goes back to. */
export const LAST_COMMIT = 'HEAD';

interface Putting {
  readonly reference: string;
  readonly path: string;
  readonly doneText: string;
}

/** Discard changes: the file goes back to the last commit. What it held since is lost, and nothing keeps a copy. */
export async function discardFileChanges(host: RestoreFileHost, file: { readonly path: string }): Promise<void> {
  const { translate } = host;
  const name = file.path.slice(file.path.lastIndexOf('/') + 1);
  const confirmed = await confirmDialog({
    title: translate('git.discard.title', { name }),
    body: translate('git.discard.body'),
    confirmLabel: translate('git.discard.confirm'),
    danger: true,
  });
  if (confirmed) {
    await putFileBack(host, { reference: LAST_COMMIT, path: file.path, doneText: translate('git.discard.done', { name }) });
  }
}

/** What a restore says about the undo of what it replaces: Desktop's edit history keeps it, Studio's has no step for it. */
export type RestoreUndo = 'undoable' | 'final';

/** Put it back from a commit's files: the file goes back to how that commit had it, and shows as an unsaved change. */
export async function restoreFileFromCommit(
  host: RestoreFileHost,
  request: { readonly commit: { readonly hash: string; readonly subject: string }; readonly path: string; readonly name: string; readonly undo: RestoreUndo },
): Promise<void> {
  const { translate } = host;
  const { commit, name } = request;
  const confirmed = await confirmDialog({
    title: translate('shell.restore.fileTitle', { name }),
    body:
      request.undo === 'undoable'
        ? translate('shell.restore.fileBody', { subject: commit.subject })
        : translate('git.restore.fileBodyFinal', { subject: commit.subject }),
    confirmLabel: translate('shell.restore.fileConfirm'),
    danger: request.undo === 'final',
  });
  if (confirmed) {
    await putFileBack(host, { reference: commit.hash, path: request.path, doneText: translate('shell.restore.fileDone', { name }) });
  }
}

async function putFileBack(host: RestoreFileHost, putting: Putting): Promise<void> {
  const { translate, showToast } = host;
  try {
    await host.prepare?.();
  } catch (error: unknown) {
    showToast(translateErrorText(cleanErrorKeepingReference(error), translate), 'error');
    return;
  }
  const restored = await restoreGitFile(host.projectPath, putting.reference, putting.path);
  if (!restored.ok) {
    showToast(translateFailure(restored, translate), 'error');
    return;
  }
  if (restored.value.missing === true) {
    showToast(translateReference(restored.value.message ?? translate('shell.restore.fileMissing'), restored.value.messageRef, translate), 'error');
    return;
  }
  try {
    await host.refresh();
  } catch (error: unknown) {
    showToast(translateErrorText(cleanErrorKeepingReference(error), translate), 'error');
    return;
  }
  showToast(putting.doneText, 'success');
}
