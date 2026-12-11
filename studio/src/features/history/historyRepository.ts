import { gitWorkspaceHistory } from './gitWorkspaceHistory';
import { readGitWorkspace } from './gitWorkspaceStorage';
import type { GitWorkspaceManifest } from './gitWorkspaceContract';
import { GIT_REFSPECS_PER_FETCH } from './gitWorkspaceObjects';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { PLATFORM_LIMITS } from '../../../vendor/stacki/shared/core/limits';
import { log, describeFiles } from '../../../vendor/stacki/electron/git/gitHistory';
import { readCommitDiff } from '../../../vendor/stacki/electron/git/gitCommitDiff';
import type { CommitDiffRequest } from '../../../vendor/stacki/shared/ipc/gitCommitDiff';
import type { Git } from '../../../vendor/stacki/electron/git/git';
import type { PublishConnection } from '../../shared/publishConnection';
import type { Result } from '../../../vendor/stacki/shared/core/result';
import type { HistoryLog } from '../../../vendor/stacki/src/features/history/historyBridge';
import { publishGit, type PublishGit } from '../publishing/publishGit';
import { published } from '../publishing/publishFailure';
import { SerialQueue } from '../../shared/serialQueue';
import { string } from '../../shared/validation';
import { parseHistoryInfo, type HistoryInfo } from './historyContract';
import { ReferencedError } from '../../shared/referencedError';

/** Pages of commits held in memory; past it the oldest read page is dropped. */
const LOG_PAGES_KEPT = 20;

interface HistorySnapshot {
  readonly directory: string;
  readonly info: HistoryInfo;
  readonly at: number;
  readonly depth: number;
  readonly remoteHeads: string;
}

// History has its own queue and private object store. Fetching Git must never block
// collaborative saves, change the checkout, or retain installation credentials on disk.
export class HistoryRepository {
  private readonly queue = new SerialQueue();
  private readonly logs = new Map<string, HistoryLog & { readonly info: HistoryInfo }>();
  private snapshot: HistorySnapshot | undefined;
  constructor(
    private readonly root: string,
    private readonly loadConnection: () => Promise<Result<PublishConnection>>,
    private readonly execute: typeof publishGit = publishGit,
    private readonly now: () => number = Date.now,
  ) {}

  read(skip: number, scope: 'all' | 'current') {
    assert(Number.isSafeInteger(skip), 'History pagination uses safe integers');
    assert(skip >= 0, 'History pagination is bounded');
    assert(skip % 30 === 0, 'History pagination uses complete pages');
    return this.queue.run(async () => {
      const snapshot = await this.refresh(skip + 31);
      const key = `${scope}:${skip}`;
      const cached = this.logs.get(key);
      if (cached) {
        return cached;
      }
      const result = await log(this.runner(snapshot.directory), {
        projectPath: this.root,
        limit: 30,
        skip,
        // Rename detection can lazily download blobs from every listed commit.
        // The graph needs only commit/tree metadata; expand a commit for its files.
        withFiles: false,
        ...(scope === 'current' ? { ref: 'refs/heads/' + snapshot.info.branch } : {}),
      });
      const commits = result.commits.map((commit) => ({
        ...commit,
        hash: historyHash(commit.hash),
        shortHash: string(commit.shortHash, 64),
        author: string(commit.author, PLATFORM_LIMITS.stringUnitsMax),
        email: string(commit.email, PLATFORM_LIMITS.stringUnitsMax),
        subject: string(commit.subject, PLATFORM_LIMITS.stringUnitsMax),
        when: string(commit.when, 100),
        files: undefined,
      }));
      const value = {
        info: snapshot.info,
        commits,
        atEnd: result.atEnd,
      };
      this.remember(key, value);
      return value;
    });
  }

  /** Keeps the newest pages: an older one is read from Git again when it is asked for. */
  private remember(key: string, value: HistoryLog & { readonly info: HistoryInfo }): void {
    const oldest = this.logs.keys().next();
    if (this.logs.size >= LOG_PAGES_KEPT && !oldest.done) {
      this.logs.delete(oldest.value);
    }
    this.logs.set(key, value);
    assert(this.logs.size <= LOG_PAGES_KEPT, 'The page cache stays at its size');
  }

  diff(request: CommitDiffRequest) {
    return this.queue.run(async () => {
      const snapshot = await this.refresh();
      const connection = await this.connection();
      // Only objects reachable from fetched branches may be inspected.
      const git = this.runner(snapshot.directory, connection.token);
      const reachable = await git(this.root, ['branch', '--contains', historyHash(request.commit), '--format=%(refname)']);
      if (!reachable.stdout) {
        throw new ReferencedError('git.studio.historyCommitGone');
      }
      return readCommitDiff(git, { ...request, projectPath: this.root });
    });
  }

  commit(hash: string) {
    const commit = historyHash(hash);
    return this.queue.run(async () => {
      const snapshot = await this.refresh();
      const connection = await this.connection();
      const git = this.runner(snapshot.directory, connection.token);
      const reachable = await git(this.root, ['branch', '--contains', commit, '--format=%(refname)']);
      if (!reachable.stdout) {
        throw new ReferencedError('git.studio.historyCommitGone');
      }
      const result = await log(git, {
        projectPath: this.root,
        ref: commit,
        limit: 1,
        skip: 0,
        withFiles: true,
      });
      return {
        commits: result.commits.map((entry) => ({
          ...entry,
          files: describeFiles(entry.files),
        })),
        atEnd: true,
      };
    });
  }

  private runner(directory: string, authorization = ''): Git {
    return async (_root, args) => {
      const result = await this.execute({ root: this.root, directory, authorization }, args, '', {
        output: 'verbatim',
      });
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return { stdout: result.value };
    };
  }

  /** The workspace is a shallow clone; a page older than what it holds fetches that much more of GitHub's history. */
  private async deepen(view: HistorySnapshot, workspace: GitWorkspaceManifest, depth: number): Promise<HistorySnapshot> {
    if (view.depth >= depth) {
      return view;
    }
    const connection = await this.connection();
    const git = { root: this.root, directory: view.directory, authorization: connection.token };
    const references = workspace.remote.map((entry) => `+refs/heads/${entry.name}:refs/remotes/origin/${entry.name}`);
    for (let start = 0; start < references.length; start += GIT_REFSPECS_PER_FETCH) {
      const batch = references.slice(start, start + GIT_REFSPECS_PER_FETCH);
      const fetched = await this.execute(git, ['fetch', '--quiet', `--depth=${depth}`, '--filter=blob:none', '--no-tags', 'origin', ...batch]);
      if (!fetched.ok) {
        throw new Error(fetched.error.message);
      }
    }
    const deeper = { ...view, depth };
    this.logs.clear();
    this.snapshot = deeper;
    return deeper;
  }

  private async connection() {
    // `published` keeps the reference to our own sentence ("Connect a GitHub repository…") for the browser to translate.
    return published(await this.loadConnection());
  }

  private async refresh(requestedDepth = 31) {
    const workspace = await readGitWorkspace(this.root);
    if (workspace) {
      if (this.snapshot?.remoteHeads === workspace.revision) {
        return this.deepen(this.snapshot, workspace, requestedDepth);
      }
      const connection = await this.connection();
      const view = await gitWorkspaceHistory(this.root, connection.token);
      assert(view !== undefined, 'The workspace history exists after reading its manifest');
      if (this.snapshot) {
        await rm(this.snapshot.directory, { recursive: true, force: true });
      }
      this.logs.clear();
      this.snapshot = view;
      return this.deepen(view, workspace, requestedDepth);
    }
    const depth = Math.max(requestedDepth, this.snapshot?.depth ?? 31);
    if (this.snapshot && this.snapshot.depth >= depth && this.now() - this.snapshot.at < 60_000) {
      return this.snapshot;
    }
    const connection = await this.connection();
    const previous = this.snapshot;
    if (previous && previous.depth >= depth) {
      const remote = `https://github.com/${connection.repository}.git`;
      const heads = await this.execute({ root: this.root, directory: previous.directory, authorization: connection.token }, ['ls-remote', '--heads', remote]);
      if (!heads.ok) {
        throw new Error(heads.error.message);
      }
      if (previous.info.repository === connection.repository && previous.info.branch === connection.branch && previous.remoteHeads === heads.value) {
        // Poll references rather than rebuilding the object store and recomputing
        // rename diffs every minute while the repository is unchanged.
        this.snapshot = { ...previous, at: this.now() };
        return this.snapshot;
      }
    }
    const parent = path.join(this.root, '.stacki/studio/state');
    await mkdir(parent, { recursive: true });
    const directory = await mkdtemp(path.join(parent, 'history-'));
    const git = { root: this.root, directory, authorization: connection.token };
    try {
      const fetched = await fetchHistory(git, connection, depth, this.execute);
      if (previous) {
        // A failed removal can leave a partial directory; never keep it cached.
        this.snapshot = undefined;
        this.logs.clear();
        await rm(previous.directory, { recursive: true, force: true });
      }
      this.snapshot = { directory, ...fetched, at: this.now(), depth };
      this.logs.clear();
      return this.snapshot;
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }
}

async function fetchHistory(
  git: PublishGit,
  connection: { readonly repository: string; readonly branch: string },
  depth: number,
  execute: typeof publishGit,
): Promise<{ readonly info: HistoryInfo; readonly remoteHeads: string }> {
  assert(depth >= 31, 'Git fetch depth includes a page and its parent');
  const run = async (args: readonly string[]) => {
    const result = await execute(git, args);
    if (!result.ok) {
      throw new Error(result.error.message);
    }
    return result.value;
  };
  await run(['init', '--bare', '--quiet', git.directory]);
  const remote = `https://github.com/${connection.repository}.git`;
  const remoteHeads = await run(['ls-remote', '--heads', remote]);
  const heads = remoteHeads.split('\n').filter(Boolean);
  const branches = heads.map((entry) => {
    const [hash, reference] = entry.split('\t');
    historyHash(hash);
    const name = string(reference, 500);
    assert(name.startsWith('refs/heads/'), 'Git heads use branch references');
    return name.slice('refs/heads/'.length);
  });
  if (!branches.includes(connection.branch)) {
    throw new ReferencedError('git.studio.historyBranchGone');
  }
  await run(['config', 'remote.origin.url', remote]);
  await run(['config', 'remote.origin.promisor', 'true']);
  await run(['config', 'remote.origin.partialclonefilter', 'blob:none']);
  for (let start = 0; start < branches.length; start += GIT_REFSPECS_PER_FETCH) {
    await run([
      'fetch',
      '--quiet',
      `--depth=${depth}`,
      '--filter=blob:none',
      '--no-tags',
      'origin',
      ...branches.slice(start, start + GIT_REFSPECS_PER_FETCH).map((branch) => `+refs/heads/${branch}:refs/heads/${branch}`),
    ]);
  }
  const info = parseHistoryInfo({
    repository: connection.repository,
    branch: connection.branch,
    branches,
    head: await run(['rev-parse', 'refs/heads/' + connection.branch]),
  });
  return { info, remoteHeads };
}

export function historyHash(input: unknown): string {
  const value = string(input, 64);
  if (!/^[a-f0-9]{40}$/.test(value)) {
    throw new Error('Invalid history commit.');
  }
  return value;
}
