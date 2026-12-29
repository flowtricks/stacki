import { mkdtemp, symlink, realpath, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { ok, type Result } from '../../shared/core/result';
import { installFolders } from '../lib/installFolders';
import { isPathWithin } from '../lib/platform';
import { checkPublishTree } from './publishSize';
import { PUBLISH_TEMPORARY_PREFIX, releasePublishTemporary } from './publishTemporary';
import { parsePublishObject, publishFilesystemFailure, readPublishHead, runPublishGit } from './publishGitCommand';

export interface PublishSource {
  readonly tree: string;
  readonly head: string | undefined;
  readonly index: string;
  readonly temporary: string;
}

export interface PublishSnapshot extends PublishSource {
  readonly root: string;
}

export async function readPublishTree(root: string): Promise<Result<string>> {
  const source = await createPublishSource(root);
  if (!source.ok) {
    return source;
  }
  // The tree is already read; a directory that will not go yet is swept later and must not fail the read.
  await releasePublishTemporary(source.value.temporary);
  return ok(source.value.tree);
}

export async function createPublishSource(root: string): Promise<Result<PublishSource>> {
  const temporary = await mkdtemp(path.join(tmpdir(), PUBLISH_TEMPORARY_PREFIX)).then(ok, publishFilesystemFailure);
  if (!temporary.ok) {
    return temporary;
  }
  // Ownership transfers only on success; failures, including assertions, still clean up the index.
  let retained = false;
  let result: Result<PublishSource>;
  try {
    result = await capturePublishSource(root, temporary.value);
    retained = result.ok;
  } finally {
    if (!retained) {
      // The capture's own failure is the answer; a stuck directory is logged and swept, never allowed to replace it.
      await releasePublishTemporary(temporary.value);
    }
  }
  return result;
}

export async function createPublishSnapshot(root: string): Promise<Result<PublishSnapshot>> {
  const source = await createPublishSource(root);
  if (!source.ok) {
    return source;
  }
  let retained = false;
  let result: Result<PublishSnapshot>;
  try {
    result = await materializePublishSource(root, source.value);
    retained = result.ok;
  } finally {
    if (!retained) {
      await releasePublishTemporary(source.value.temporary);
    }
  }
  return result;
}

export async function publishTree(root: string, index: string): Promise<Result<string>> {
  const options = { env: { ...process.env, GIT_INDEX_FILE: index }, timeout: 600_000 };
  // A private index captures tracked and unignored files without disturbing staged changes.
  const staged = await runPublishGit(root, ['add', '--all', '--', '.'], options);
  if (!staged.ok) {
    return staged;
  }
  const tree = await runPublishGit(root, ['write-tree'], options);
  return tree.ok ? parsePublishObject(tree.value.trim()) : tree;
}

async function capturePublishSource(root: string, temporary: string): Promise<Result<PublishSource>> {
  const index = path.join(temporary, 'index');
  const head = await readPublishHead(root);
  if (!head.ok) {
    return head;
  }
  const initialized = await runPublishGit(root, ['read-tree', head.value ?? '--empty'], {
    env: { ...process.env, GIT_INDEX_FILE: index },
  });
  if (!initialized.ok) {
    return initialized;
  }
  const tree = await publishTree(root, index);
  if (!tree.ok) {
    return tree;
  }
  const captured = await checkPublishTree(root, tree.value);
  return captured.ok ? ok({ tree: tree.value, head: head.value, index, temporary }) : captured;
}

async function materializePublishSource(root: string, source: PublishSource): Promise<Result<PublishSnapshot>> {
  const snapshot = path.join(source.temporary, 'site');
  const directory = await mkdir(snapshot).then(ok, publishFilesystemFailure);
  if (!directory.ok) {
    return directory;
  }
  // Empty when the site is the whole repository, else the site's folder inside it, such as `apps/web/`. The tree is the
  // repository's either way, so the copy is too: a site in a workspace reads files above its own folder.
  const prefix = await runPublishGit(root, ['rev-parse', '--show-prefix']);
  if (!prefix.ok) {
    return prefix;
  }
  const folders = prefix.value
    .replace(/\r?\n$/, '')
    .split('/')
    .filter((folder) => folder.length > 0);
  const repository = path.resolve(root, ...folders.map(() => '..'));
  const checkout = await runPublishGit(repository, ['checkout-index', '--all', `--prefix=${snapshot}${path.sep}`], {
    env: { ...process.env, GIT_INDEX_FILE: source.index },
  });
  if (!checkout.ok) {
    return checkout;
  }
  const site = path.join(snapshot, ...folders);
  // A site folder with nothing in the tree has no copy to build, and no folder to link its packages into.
  const present = await stat(site).then(ok, publishFilesystemFailure);
  if (!present.ok) {
    return present;
  }
  const linked = await linkInstalledPackages(root, site, snapshot);
  return linked.ok ? ok({ ...source, root: site }) : linked;
}

/**
 * Links every node_modules this site's packages come from into the same place in the copy. A site of its own has one. A
 * workspace has more: npm, Yarn and Bun's hoisted linker install at the workspace's root, and pnpm and Bun's isolated
 * linker keep the store there and leave links to it beside each package. Those links are relative, and still resolve:
 * the folder holding them is the real one.
 */
async function linkInstalledPackages(root: string, site: string, snapshot: string): Promise<Result<void>> {
  let missing: Result<void> | undefined;
  let linkedCount = 0;
  for (const folder of installFolders(root)) {
    const target = path.resolve(site, path.relative(root, folder));
    if (!isPathWithin(snapshot, target)) {
      break; // Above the repository, which is all the copy holds.
    }
    const dependencies = await realpath(path.join(folder, 'node_modules')).then(ok, publishFilesystemFailure);
    if (!dependencies.ok) {
      missing ??= dependencies;
      continue;
    }
    const linked = await symlink(dependencies.value, path.join(target, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir').then(
      () => ok(undefined),
      publishFilesystemFailure,
    );
    if (!linked.ok) {
      return linked;
    }
    linkedCount += 1;
  }
  if (linkedCount > 0) {
    return ok(undefined);
  }
  assert(missing !== undefined, 'linkInstalledPackages: the site itself is asked for its packages');
  return missing;
}
