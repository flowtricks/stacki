import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { published } from '../publishing/publishFailure';
import { publishGit } from '../publishing/publishGit';
import { gitBranchName, gitRevision, gitWorkspaceBranch, type GitWorkspaceManifest } from './gitWorkspaceContract';
import type { GitWorkspace, GitWorkspaceState } from './gitWorkspace';
import { gitWorkspaceCommit, gitWorkspaceRun, snapshotGitWorkspace, fetchGitWorkspaceHeads, type GitWorkspaceRun } from './gitWorkspaceObjects';
import { mergeGitWorkspace } from './gitWorkspaceMerge';
import { checkpointGitWorkspace } from './gitWorkspaceCheckpoint';
import { prepareGitWorkspaceCheckout } from './gitWorkspaceCheckout';
import { setGitWorkspaceBusy, gitWorkspaceNeedsRecovery } from './gitWorkspaceLease';
import { gitWorkspaceTree } from './gitWorkspaceTree';
import type { createRooms } from '../collaboration/rooms';
import { emptyAssetState } from '../assets/assetStateTypes';
import { saveAssetState } from '../assets/assetState';
import { ReferencedError } from '../../shared/referencedError';
import { described } from '../../../vendor/stacki/shared/properties/i18n/messageRef';

export async function pullGitWorkspace(state: GitWorkspaceState) {
  const remote = await fetchGitWorkspaceHeads(gitWorkspaceRun(state.git));
  const target = remote.find((entry) => entry.name === state.manifest.branch);
  if (!target) {
    throw new ReferencedError('git.studio.notPushed');
  }
  const result = await mergeGitWorkspace(state, 'refs/remotes/origin/' + state.manifest.branch, target.head);
  return result.manifest
    ? {
        ...result,
        manifest: {
          ...result.manifest,
          remote,
          branches: [
            ...result.manifest.branches,
            ...remote
              .filter((entry) => !result.manifest.branches.some((local) => local.name === entry.name))
              .map((entry) => ({ ...entry, workspace: randomUUID() })),
          ],
        },
      }
    : { ...result, review: { target: target.head, remote } };
}
export async function parkGitWorkspace(state: GitWorkspaceState) {
  const { git, manifest } = state;
  const current = gitWorkspaceBranch(manifest);
  if (manifest.parked.some((branch) => branch.name === current.name)) {
    throw new ReferencedError('git.studio.parkedExists');
  }
  const run = gitWorkspaceRun(git);
  const tree = await snapshotGitWorkspace(git, current.head);
  const parked = tree !== (await run(['rev-parse', current.head + '^{tree}']));
  const snapshot = await gitWorkspaceCommit(run, tree, [current.head], 'Parked Studio changes');
  return {
    manifest: {
      ...manifest,
      draft: current.head,
      parked: parked ? [...manifest.parked, { name: current.name, head: snapshot }] : manifest.parked,
    },
    target: current.head,
    result: { ok: true, parked, branch: current.name },
  };
}
export async function unparkGitWorkspace(state: GitWorkspaceState) {
  const { manifest, git } = state;
  const waiting = manifest.parked.find((branch) => branch.name === manifest.branch);
  if (!waiting) {
    return { result: { restored: false } };
  }
  const merged = await mergeGitWorkspace(state, manifest.branch, waiting.head);
  if (!merged.manifest || !merged.target) {
    const parkedConflict = described('git.studio.parkedConflict');
    return {
      result: {
        restored: false,
        error: parkedConflict.message,
        errorRef: parkedConflict.messageRef,
      },
    };
  }
  const run = gitWorkspaceRun(git);
  const tree = await run(['rev-parse', merged.target + '^{tree}']);
  const draft = await gitWorkspaceCommit(run, tree, [gitWorkspaceBranch(manifest).head], 'Restored Studio draft');
  return {
    manifest: {
      ...manifest,
      draft,
      parked: manifest.parked.filter((branch) => branch.name !== manifest.branch),
    },
    target: draft,
    result: { restored: true },
  };
}
export async function deleteGitWorkspaceBranch(state: GitWorkspaceState, input: { readonly branch: string; readonly force?: boolean }) {
  const name = gitBranchName(input.branch);
  const { manifest, git } = state;
  if ([manifest.branch, 'main', 'master'].includes(name)) {
    throw new ReferencedError('git.studio.deleteProtected');
  }
  const branch = manifest.branches.find((entry) => entry.name === name);
  if (!branch) {
    throw new ReferencedError('git.studio.branchGone');
  }
  const merged = await publishGit(git, ['merge-base', '--is-ancestor', branch.head, gitWorkspaceBranch(manifest).head]);
  if (!merged.ok && !input.force) {
    return {
      ok: false as const,
      unmerged: true as const,
      ...described('git.action.delete.unmerged', { branch: name }),
    };
  }
  if (merged.ok) {
    published(merged);
  }
  await checkpointGitWorkspace(git, manifest, {
    ...manifest,
    branches: manifest.branches.filter((entry) => entry.name !== name),
  });
  return { ok: true as const };
}

/**
 * Run one task on the Git workspace with every lock it needs, in the one order all callers take them: the workspace
 * queue, then the project coordinator. Edits in flight are saved first, so the task sees the draft as people left it.
 * `admit` runs inside the queue, before anything changes, to refuse a task that must not start now.
 */
export async function lockedGitWorkspace<T>(
  root: string,
  workspace: GitWorkspace,
  rooms: ReturnType<typeof createRooms>,
  task: (state: GitWorkspaceState) => Promise<T>,
  admit?: () => void,
): Promise<T> {
  return workspace.queue.run(async () => {
    admit?.();
    return rooms.coordinator.run(async () => {
      setGitWorkspaceBusy(root, 'working');
      try {
        await rooms.persist();
        const state = await workspace.load();
        // A Git command stopped at its time or disk limit leaves this lock, and every later command
        // then fails. The coordinator held here admits one workspace index user, so the lock is stale.
        await rm(path.join(state.git.directory, 'index.lock'), { force: true });
        return await task(state);
      } finally {
        if (!gitWorkspaceNeedsRecovery(root)) {
          setGitWorkspaceBusy(root, 'idle');
        }
      }
    });
  });
}

/** Check out a changed workspace manifest: the files, the draft namespace and the GitHub baseline move together. */
export async function applyGitWorkspaceChange(
  state: GitWorkspaceState,
  rooms: ReturnType<typeof createRooms>,
  change: {
    readonly result: unknown;
    readonly manifest?: GitWorkspaceManifest;
    readonly target?: string;
  },
) {
  if (!change.manifest || !change.target) {
    return change.result;
  }
  const root = state.git.root;
  setGitWorkspaceBusy(root, 'working');
  let persisted = false;
  const staged = await prepareGitWorkspaceCheckout(state.git, gitWorkspaceBranch(state.manifest).head, change.target);
  try {
    // A new document namespace prevents offline edits on the old checkout from
    // being replayed onto the replacement tree, even when the file names match.
    const manifest = {
      ...change.manifest,
      branches: change.manifest.branches.map((entry) => (entry.name === change.manifest?.branch ? { ...entry, workspace: randomUUID() } : entry)),
    };
    const saved = await checkpointGitWorkspace(state.git, state.manifest, manifest);
    persisted = true;
    await staged.apply();
    await rm(path.join(root, '.stacki/studio/state/asset-state.json'), { force: true });
    await saveAssetState(root, emptyAssetState);
    const remote = saved.remote.find((entry) => entry.name === saved.branch);
    await writeFile(path.join(root, '.stacki/studio/state/github-base.json'), JSON.stringify({ sha: remote?.head ?? gitWorkspaceBranch(saved).head }));
    await rooms.resetWorkspace();
    setGitWorkspaceBusy(root, 'idle');
    return change.result;
  } catch (error) {
    setGitWorkspaceBusy(root, persisted || gitWorkspaceNeedsRecovery(root) ? 'recovery' : 'idle');
    throw error;
  } finally {
    await staged.dispose();
  }
}

// Keep the Studio draft level with GitHub before it is published or sent for review.
//
// Why: someone may push code to GitHub while a person edits in Studio. Publishing then refused with "GitHub changed"
// until somebody with the Git panel pulled, and a person who never sees Git could not go on. Following GitHub takes the
// new commits in without asking whenever they touch no file the draft changed differently, and refuses otherwise,
// leaving the draft exactly as it was. Nothing is ever discarded.
//
// How: a draft without commits of its own (the usual case for people who never see Git) gets the new GitHub tree with
// its own changed files laid over it. That is a tree operation on hashes only, so the blobless workspace downloads no
// file content to decide or to build it. A branch with commits of its own goes through the ordinary Pull merge.
/** What following GitHub did. Only `pulled` changed the workspace. */
export type GitHubFollow =
  | { readonly kind: 'current' }
  | { readonly kind: 'pulled'; readonly sha: string }
  | { readonly kind: 'overlap'; readonly files: readonly string[] }
  | { readonly kind: 'refused' };

/** A tree entry as `ls-tree` lists it: what the overlay compares and writes. */
export interface FollowEntry {
  readonly mode: string;
  readonly sha: string;
}

export type FollowPlan = { readonly kind: 'overlay'; readonly index: string } | { readonly kind: 'overlap'; readonly files: readonly string[] };

/** Take GitHub's new commits into the active branch when they leave the draft's own changes alone. */
export async function followGitHub(root: string, workspace: GitWorkspace, rooms: ReturnType<typeof createRooms>): Promise<GitHubFollow> {
  return lockedGitWorkspace(root, workspace, rooms, async (state) => {
    const run = gitWorkspaceRun(state.git);
    const remote = await fetchGitWorkspaceHeads(run);
    const known = state.manifest.remote.find((entry) => entry.name === state.manifest.branch);
    const target = remote.find((entry) => entry.name === state.manifest.branch);
    if (target === undefined) {
      // A branch that was never pushed has nothing on GitHub to follow.
      return { kind: 'current' };
    }
    if (known !== undefined && known.head === target.head) {
      return { kind: 'current' };
    }
    const branch = gitWorkspaceBranch(state.manifest);
    if (known !== undefined && known.head === branch.head) {
      return overlayGitHub(state, rooms, run, remote, gitRevision(target.head));
    }
    return mergeGitHub(state, rooms, run, gitRevision(target.head));
  });
}

/**
 * The index lines that lay the draft's own changes over GitHub's new tree, or the files where both changed the same
 * file differently. Pure: the caller lists the trees, this decides.
 */
export function planFollow(input: {
  readonly draftChanged: readonly string[];
  readonly incoming: ReadonlySet<string>;
  readonly draft: ReadonlyMap<string, FollowEntry>;
  readonly target: ReadonlyMap<string, FollowEntry>;
}): FollowPlan {
  assert(new Set(input.draftChanged).size === input.draftChanged.length, 'Each changed file is listed once');
  const overlap: string[] = [];
  const lines: string[] = [];
  for (const file of input.draftChanged) {
    const ours = input.draft.get(file);
    if (input.incoming.has(file)) {
      // Both changed it: identical results (a reviewed change that came back merged) are no conflict.
      if (!sameEntry(ours, input.target.get(file))) {
        overlap.push(file);
      }
    } else {
      lines.push(ours === undefined ? `0 ${'0'.repeat(40)}\t${file}\0` : `${ours.mode} ${ours.sha}\t${file}\0`);
    }
  }
  if (overlap.length > 0) {
    return { kind: 'overlap', files: overlap.sort() };
  }
  assert(lines.length <= input.draftChanged.length, 'The overlay writes no file the draft did not change');
  return { kind: 'overlay', index: lines.join('') };
}

function sameEntry(left: FollowEntry | undefined, right: FollowEntry | undefined): boolean {
  if (left === undefined) {
    return right === undefined;
  }
  if (right === undefined) {
    return false;
  }
  return left.mode === right.mode && left.sha === right.sha;
}

async function overlayGitHub(
  state: GitWorkspaceState,
  rooms: ReturnType<typeof createRooms>,
  run: GitWorkspaceRun,
  remote: GitWorkspaceManifest['remote'],
  target: string,
): Promise<GitHubFollow> {
  const head = gitWorkspaceBranch(state.manifest).head;
  const draft = await snapshotGitWorkspace(state.git, head);
  const plan = planFollow({
    draftChanged: await changedPaths(run, head, draft),
    incoming: new Set(await changedPaths(run, head, target)),
    draft: await treeEntries(run, draft),
    target: await treeEntries(run, target),
  });
  if (plan.kind === 'overlap') {
    return plan;
  }
  await run(['read-tree', target]);
  if (plan.index.length > 0) {
    await run(['update-index', '-z', '--index-info'], plan.index);
  }
  // Inherited entries come from GitHub's validated tree; their contents stay on GitHub until a checkout needs them.
  const tree = gitRevision(await run(['write-tree', '--missing-ok']));
  const snapshot = await gitWorkspaceCommit(run, tree, [target], 'Studio working draft');
  const manifest: GitWorkspaceManifest = {
    ...state.manifest,
    draft: snapshot,
    remote,
    branches: state.manifest.branches.map((entry) => (entry.name === state.manifest.branch ? { ...entry, head: target } : entry)),
  };
  await applyGitWorkspaceChange(state, rooms, { result: undefined, manifest, target: snapshot });
  return { kind: 'pulled', sha: target };
}

async function mergeGitHub(state: GitWorkspaceState, rooms: ReturnType<typeof createRooms>, run: GitWorkspaceRun, target: string): Promise<GitHubFollow> {
  const head = gitWorkspaceBranch(state.manifest).head;
  const draft = await snapshotGitWorkspace(state.git, head);
  // The merge refuses a draft that changed a file GitHub changed; ask first, so the answer names the files.
  const plan = planFollow({
    draftChanged: await changedPaths(run, head, draft),
    incoming: new Set(await changedPaths(run, head, target)),
    draft: await treeEntries(run, draft),
    target: await treeEntries(run, target),
  });
  if (plan.kind === 'overlap') {
    return plan;
  }
  const pulled = await pullGitWorkspace(state);
  if (pulled.manifest === undefined) {
    // A conflict between commits, or unrelated histories: the Git panel shows it to someone who can resolve it.
    return { kind: 'refused' };
  }
  await applyGitWorkspaceChange(state, rooms, pulled);
  return { kind: 'pulled', sha: target };
}

async function changedPaths(run: GitWorkspaceRun, from: string, to: string): Promise<readonly string[]> {
  const output = await run(['diff', '--name-only', '--no-renames', '-z', from, to]);
  return output.split('\0').filter(Boolean);
}

async function treeEntries(run: GitWorkspaceRun, tree: string): Promise<ReadonlyMap<string, FollowEntry>> {
  return new Map((await gitWorkspaceTree(run, tree)).map((entry) => [entry.path, { mode: entry.mode, sha: entry.sha }]));
}

/**
 * GitHub's head of the active branch when it is ahead of what the workspace last took in, else undefined. Reads only:
 * one `ls-remote`, nothing fetched, no file touched, so the sync poll can ask it often.
 */
export async function gitHubAhead(workspace: GitWorkspace): Promise<string | undefined> {
  return workspace.queue.run(async () => {
    const state = await workspace.load();
    const run = gitWorkspaceRun(state.git);
    const listed = await run(['ls-remote', '--heads', 'origin', 'refs/heads/' + state.manifest.branch]);
    const head = listed.split('\t')[0] ?? '';
    if (head === '') {
      return undefined;
    }
    const known = state.manifest.remote.find((entry) => entry.name === state.manifest.branch)?.head;
    if (head === known) {
      return undefined;
    }
    return gitRevision(head);
  });
}
