// Design mode (experimental, removable: docs/design-mode/REMOVE.md): the packages of a sandbox copy.
//
// Where a site's packages are depends on what installed them. Its own node_modules may hold them all; in a workspace
// it may hold links into the workspace root's store (pnpm, Bun's isolated linker), a few packages, or be missing, with
// everything at the root (npm, Yarn, Bun hoisted). The copy then mirrors the workspace: the root's node_modules is
// cloned too, at the same place relative to the site, so every link and every lookup upward lands inside the copy.
//
// What stays refused: only the node_modules of the folders this site installs into (lib/installFolders.ts) are
// copied. A package of the site's own that is really anywhere else (a linked folder, a sibling project of the
// workspace, a store shared by every project) is somebody else's folder, and refuses the copy. No link in a copy
// ever leads out of it: links are made again to name the copy's own files, and one that cannot be is left out.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { extendedConfigs, type ExtendedConfig } from '../../lib/extendedConfigs';
import { installFolders } from '../../lib/installFolders';
import { readJson } from '../../lib/mainHelpers';
import { isPathWithin } from '../../lib/platform';

export const DESIGN_MODULE_LIMITS = {
  /** File system operations in flight at once, during a walk and a copy. */
  operationsInFlightMax: 16,
  /** How long cloning one node_modules may take. */
  cloneTimeoutMs: 300_000,
} as const satisfies Record<string, number>;

const MODULES = 'node_modules';
/** Where pnpm and Bun's isolated linker keep the packages themselves, inside node_modules. */
const STORES: ReadonlySet<string> = new Set(['.pnpm', '.bun']);
/** What tells a folder is a workspace's root, copied so that the copy's lookups upward end where the project's do. */
const WORKSPACE_FILES = ['package.json', 'pnpm-workspace.yaml'] as const;

/** The folders whose node_modules a copy needs: the site alone, or up to its workspace's root. */
export interface ModulesPlan {
  /** The outermost folder mirrored: the site itself, or a folder above it. */
  readonly top: string;
  /** Every folder from the site up to `top` that has a node_modules, nearest first. */
  readonly folders: readonly string[];
  /** The files above the site that its tsconfig extends. */
  readonly configs: readonly ExtendedConfig[];
}

/** Which node_modules a copy of this site needs, or `outside-link` when a package of its own is outside them all. */
export async function planModules(realRoot: string): Promise<ModulesPlan | 'outside-link'> {
  const chain = installFolders(realRoot);
  assert(chain[0] !== undefined, 'planModules: the site is the first folder');
  const installed: { readonly level: number; readonly folder: string; readonly modules: string }[] = [];
  for (const [level, folder] of chain.entries()) {
    const modules = path.join(folder, MODULES);
    const stat = await fs.promises.lstat(modules).catch(() => undefined);
    if (stat?.isDirectory() === true) {
      installed.push({ level, folder, modules });
    } else if (stat !== undefined && level === 0) {
      return 'outside-link'; // The whole folder is a link: what it leads to is not this site's alone.
    }
  }
  const sought = [...new Set(['astro', ...dependencyNames(realRoot), ...(await linkedNames(path.join(realRoot, MODULES)))])];
  const levels = new Map<string, number>();
  let outside = false;
  await inBatches(sought, async (name) => {
    for (const { level, modules } of installed) {
      const real = await realTarget(path.join(modules, name));
      if (real === undefined) {
        continue;
      }
      const holder = isPathWithin(realRoot, real) ? 0 : installed.find((each) => isPathWithin(each.modules, real))?.level;
      if (holder === undefined) {
        outside = true;
      } else {
        levels.set(name, Math.max(level, holder));
      }
      return;
    }
  });
  if (outside || !levels.has('astro')) {
    return 'outside-link';
  }
  const highest = [...levels.values()].reduce((most, level) => Math.max(most, level), 0);
  const configs = extendedConfigs(realRoot, chain.at(-1) ?? realRoot);
  // Mirrored as far up as the packages and every config file need, and no further.
  const top = chain.find((folder, level) => level >= highest && configs.every((config) => isPathWithin(folder, config.named)));
  assert(top !== undefined, 'planModules: the packages and the configs are in folders of the chain');
  return { top, folders: installed.filter((each) => each.level <= highest).map((each) => each.folder), configs };
}

/** Where `file`, in or above the site, is in the copy whose outermost folder is `copyTop`. */
export function inCopy(plan: ModulesPlan, copyTop: string, file: string): string {
  assert(isPathWithin(plan.top, file), 'inCopy: only a file of the mirrored folders has a place in the copy');
  return path.join(copyTop, path.relative(plan.top, file));
}

/** Clones every node_modules of the plan into the copy, and copies its config files. The site's own files are there already. */
export async function copyModules(
  plan: ModulesPlan,
  input: { readonly realRoot: string; readonly copyTop: string; readonly cancelled: () => boolean },
): Promise<void> {
  const { realRoot, copyTop } = input;
  // Where a link's real target is in the copy; undefined for a target that is not copied.
  const mapped = (target: string): string | undefined => {
    const copied = isPathWithin(realRoot, target) || plan.folders.some((folder) => isPathWithin(path.join(folder, MODULES), target));
    return copied ? inCopy(plan, copyTop, target) : undefined;
  };
  for (const folder of plan.folders) {
    if (input.cancelled()) {
      return;
    }
    const target = inCopy(plan, copyTop, folder);
    if (folder !== realRoot) {
      await fs.promises.mkdir(target, { recursive: true });
      await copyWorkspaceFiles(folder, target);
    }
    await cloneModules(path.join(folder, MODULES), path.join(target, MODULES), mapped);
  }
  for (const { named, real } of plan.configs) {
    const target = inCopy(plan, copyTop, named);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.copyFile(real, target);
  }
}

async function copyWorkspaceFiles(folder: string, target: string): Promise<void> {
  for (const name of WORKSPACE_FILES) {
    const stat = await fs.promises.lstat(path.join(folder, name)).catch(() => undefined);
    if (stat?.isFile() === true) {
      await fs.promises.copyFile(path.join(folder, name), path.join(target, name));
    }
  }
}

type Mapped = (target: string) => string | undefined;

/** Clones one node_modules. macOS clones the whole tree in one call; elsewhere Node copies it, cloning where it can. */
async function cloneModules(source: string, target: string, mapped: Mapped): Promise<void> {
  if (process.platform === 'darwin') {
    await run('cp', ['-c', '-R', source, target]);
    // A relative link in the tree already names the copy's own file; the others are made again.
    await eachModuleLink(target, async (link) => {
      const original = path.join(source, path.relative(target, link));
      if (path.isAbsolute(await fs.promises.readlink(link)) || (await mappedTarget(original, mapped)) === undefined) {
        await fs.promises.unlink(link);
        await makeLink(original, link, mapped);
      }
    });
    return;
  }
  await fs.promises.cp(source, target, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    // Links are made here, not by `cp`: on Windows it would copy a junction's whole path, which leads back to the
    // project, and as a symbolic link, which most people there may not make.
    filter: async (from, to) => {
      if (!(await fs.promises.lstat(from)).isSymbolicLink()) {
        return true;
      }
      await makeLink(from, to, mapped);
      return false;
    },
  });
}

async function mappedTarget(original: string, mapped: Mapped): Promise<string | undefined> {
  const real = await realTarget(original);
  return real === undefined ? undefined : mapped(real);
}

/** Makes `link` name the copy's own version of what `original` leads to; nothing, when the copy has none. */
async function makeLink(original: string, link: string, mapped: Mapped): Promise<void> {
  const target = await mappedTarget(original, mapped);
  if (target === undefined) {
    return;
  }
  if (process.platform === 'win32' && (await fs.promises.stat(original)).isDirectory()) {
    await fs.promises.symlink(target, link, 'junction');
    return;
  }
  await fs.promises.symlink(path.relative(path.dirname(link), target), link);
}

function run(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', timeout: DESIGN_MODULE_LIMITS.cloneTimeoutMs });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${String(code)}`))));
  });
}

/** Whether every package link of the copy's node_modules stays inside the copy: the check paired with copyModules. */
export async function modulesSealed(plan: ModulesPlan, copyTop: string): Promise<boolean> {
  const realTop = await fs.promises.realpath(copyTop);
  let sealed = true;
  for (const folder of plan.folders) {
    await eachModuleLink(path.join(inCopy(plan, copyTop, folder), MODULES), async (link) => {
      const real = await realTarget(link);
      if (real !== undefined && !isPathWithin(realTop, real)) {
        sealed = false;
      }
    });
  }
  return sealed;
}

/** Visits every link where package managers put them: node_modules, its scopes, and the same in each package of a store. */
async function eachModuleLink(modules: string, visit: (link: string) => Promise<void>): Promise<void> {
  const stores = (await entriesIn(modules)).filter((entry) => entry.isDirectory() && STORES.has(entry.name));
  const folders = [modules];
  for (const store of stores) {
    for (const entry of await entriesIn(path.join(modules, store.name))) {
      if (entry.isDirectory()) {
        // The store's own `node_modules` links every package once; the others are one package's folder each.
        const inner = entry.name === MODULES ? [entry.name] : [entry.name, MODULES];
        folders.push(path.join(modules, store.name, ...inner));
      }
    }
  }
  await inBatches(folders, async (folder) => {
    for (const entry of await entriesIn(folder)) {
      if (entry.isSymbolicLink()) {
        await visit(path.join(folder, entry.name));
      } else if (entry.isDirectory() && (entry.name.startsWith('@') || entry.name === '.bin')) {
        for (const inner of await entriesIn(path.join(folder, entry.name))) {
          if (inner.isSymbolicLink()) {
            await visit(path.join(folder, entry.name, inner.name));
          }
        }
      }
    }
  });
}

async function entriesIn(folder: string): Promise<readonly fs.Dirent[]> {
  try {
    return await fs.promises.readdir(folder, { withFileTypes: true });
  } catch (error: unknown) {
    // A store's folder with no packages in it. Anything else unread could hide a link, so it fails the copy.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

/** The packages linked at the top of the site's node_modules, by name. */
async function linkedNames(modules: string): Promise<readonly string[]> {
  const names: string[] = [];
  for (const entry of await entriesIn(modules)) {
    if (entry.isSymbolicLink()) {
      names.push(entry.name);
    } else if (entry.isDirectory() && entry.name.startsWith('@')) {
      const scoped = await entriesIn(path.join(modules, entry.name));
      names.push(...scoped.filter((inner) => inner.isSymbolicLink()).map((inner) => `${entry.name}/${inner.name}`));
    }
  }
  return names;
}

function dependencyNames(realRoot: string): readonly string[] {
  let manifest: Readonly<Record<string, unknown>> | undefined;
  try {
    manifest = toRecord(readJson(path.join(realRoot, 'package.json')));
  } catch {
    return []; // No package.json, or one that is not JSON: only what is linked is known.
  }
  return ['dependencies', 'devDependencies'].flatMap((section) => Object.keys(toRecord(manifest?.[section]) ?? {}));
}

// A link whose target is missing leads nowhere.
async function realTarget(link: string): Promise<string | undefined> {
  try {
    return await fs.promises.realpath(link);
  } catch {
    return undefined;
  }
}

/** Runs `work` on every item, with at most operationsInFlightMax at once. */
export async function inBatches<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const lanes = Array.from({ length: Math.min(DESIGN_MODULE_LIMITS.operationsInFlightMax, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      if (item !== undefined) {
        await work(item);
      }
    }
  });
  await Promise.all(lanes);
}
