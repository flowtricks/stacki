// Putting one file back to how a commit had it: the Git panel's "Discard changes" (the last commit, `HEAD`) and the
// history's "Put it back" (any commit), for the hosted Studio. Desktop does the same with `git checkout <commit> -- file`.
//
// Why it goes through the rooms and not the checkout machinery: a branch switch replaces the whole tree and retires every
// open document (applyGitWorkspaceChange). One file is an ordinary edit of that file, so it takes the project's single
// writer (the coordinator the route already holds), reaches every open editor as an update, and is judged by the same
// rules as any other write from this role: a role that may not write code cannot get code in through the Git panel.
import { publishGit, type PublishGit } from '../publishing/publishGit';
import { published } from '../publishing/publishFailure';
import { limitsEditing, type RoleView } from '../../../vendor/stacki/shared/properties/projectRoles';
import { assert } from '../../../vendor/stacki/shared/core/assert';
import { described } from '../../../vendor/stacki/shared/properties/i18n/messageRef';
import type { createRooms } from '../collaboration/rooms';
import { assertDocumentChangeAllowed, assertEditorContentAllowed } from '../roles/documentAccess';
import { CodeRefusal, fileKind, writesCode } from '../roles/codeGuard';
import { assertRoleWrite } from '../roles/writeRules';
import { changeFiles } from '../project/changeFiles';
import { readSource } from '../project/projectServer';
import { sourcePath } from '../../shared/validation';
import { gitRevision, gitWorkspaceBranch } from './gitWorkspaceContract';
import type { GitWorkspaceState } from './gitWorkspace';

export type RestoreFileResult = { readonly ok: true } | ({ readonly ok: false; readonly missing: true } & ReturnType<typeof described>);

/** The newest version is `HEAD`: the branch's last commit, which is what "discard" goes back to. Anything else is a commit's hash. */
export const RESTORE_LAST_COMMIT = 'HEAD';

/**
 * The caller holds the project coordinator (the Git route does for every command), so the read of the file's current
 * text, the checks and the write are one step that no other writer interleaves with.
 */
export async function restoreGitWorkspaceFile(
  state: GitWorkspaceState,
  rooms: ReturnType<typeof createRooms>,
  input: { readonly ref: string; readonly path: string },
  role: RoleView,
): Promise<RestoreFileResult> {
  const file = sourcePath(input.path);
  const head = gitWorkspaceBranch(state.manifest).head;
  const commit = input.ref === RESTORE_LAST_COMMIT ? head : gitRevision(input.ref);
  // An older version can hold code the project has since dropped, so only a role that writes code may bring it back. The last
  // commit is the project's own published state: a role that writes no code may go back to it, and nothing else.
  if (commit !== head && !writesCode(role)) {
    throw new CodeRefusal(role, file);
  }
  const source = await readFileAt(state.git, commit, file);
  if (source === undefined) {
    return { ok: false, missing: true, ...described('git.error.restoreMissing') };
  }
  const before = await rooms.read(file).catch(() => undefined);
  if (before === source) {
    return { ok: true };
  }
  await assertRestoreAllowed(role, rooms, state.git.root, { file, before, after: source, ofLastCommit: commit === head });
  await changeFiles(state.git.root, rooms, [{ file, source }]);
  assert((await rooms.read(file)) === source, 'The restored file holds the version that was asked for');
  return { ok: true };
}

async function readFileAt(git: PublishGit, commit: string, file: string): Promise<string | undefined> {
  const exists = await publishGit(git, ['cat-file', '-e', `${commit}:${file}`]);
  if (!exists.ok) {
    return undefined;
  }
  // Verbatim: a trimmed read would drop the file's last newline, and the restore would not be the version it names.
  return published(await publishGit(git, ['show', `${commit}:${file}`], '', { output: 'verbatim' }));
}

async function assertRestoreAllowed(
  role: RoleView,
  rooms: ReturnType<typeof createRooms>,
  root: string,
  change: { readonly file: string; readonly before: string | undefined; readonly after: string; readonly ofLastCommit: boolean },
): Promise<void> {
  if (role.isAdmin) {
    return;
  }
  const { file, before, after } = change;
  // The last commit's code is the project's own, as the other side of a merge is: going back to it is not new code.
  if (change.ofLastCommit && fileKind(file) !== 'inert') {
    await rooms.guard.retain(file, after);
  }
  // A file that is not there yet is judged as a change from nothing; an empty one has no change to judge.
  if ((before ?? '') !== after) {
    assertDocumentChangeAllowed(role, file, before ?? '', after);
  }
  await assertRoleWrite(role, { file, before, after }, rooms.guard);
  if (limitsEditing(role.editorOff) && before !== undefined) {
    await assertEditorContentAllowed(role, file, { before, after }, (name) => readSource(root, name).catch(() => undefined));
  }
}
